#!/bin/sh
set -e

printf "Starting CyntrolX Sign\n"

# Database URL. Either set NEXT_PRIVATE_DATABASE_URL directly, or pass the parts
# (CYNTROLX_SIGN_DB_HOST, _PORT, _NAME, _USER, _PASSWORD, _SSLMODE) so that no URL
# containing the password has to be stored anywhere, e.g. an ECS task definition
# that injects only the password from Secrets Manager.
if [ -z "$NEXT_PRIVATE_DATABASE_URL" ] && [ -n "$CYNTROLX_SIGN_DB_HOST" ]; then
    DB_USER_ENC="$(node -e 'process.stdout.write(encodeURIComponent(process.env.CYNTROLX_SIGN_DB_USER || "postgres"))')"
    DB_PASSWORD_ENC="$(node -e 'process.stdout.write(encodeURIComponent(process.env.CYNTROLX_SIGN_DB_PASSWORD || ""))')"
    export NEXT_PRIVATE_DATABASE_URL="postgresql://${DB_USER_ENC}:${DB_PASSWORD_ENC}@${CYNTROLX_SIGN_DB_HOST}:${CYNTROLX_SIGN_DB_PORT:-5432}/${CYNTROLX_SIGN_DB_NAME:-cyntrolxsign}?sslmode=${CYNTROLX_SIGN_DB_SSLMODE:-require}"
    unset DB_USER_ENC DB_PASSWORD_ENC
fi

if [ -z "$NEXT_PRIVATE_DATABASE_URL" ]; then
    printf "NEXT_PRIVATE_DATABASE_URL (or CYNTROLX_SIGN_DB_HOST and friends) is not set\n" >&2
    exit 1
fi

# The Prisma schema requires a direct URL. Without a connection pooler, it is the same as the database URL.
export NEXT_PRIVATE_DIRECT_DATABASE_URL="${NEXT_PRIVATE_DIRECT_DATABASE_URL:-$NEXT_PRIVATE_DATABASE_URL}"

# Signing certificate: base64 contents (NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS) or a file path.
CERT_PATH="${NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH:-/opt/documenso/cert.p12}"

if [ "${NEXT_PRIVATE_SIGNING_TRANSPORT:-local}" != "local" ]; then
    printf "Signing transport: %s\n" "$NEXT_PRIVATE_SIGNING_TRANSPORT"
elif [ -n "$NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS" ]; then
    printf "Signing certificate: provided as base64 contents\n"
elif [ -f "$CERT_PATH" ] && [ -r "$CERT_PATH" ]; then
    printf "Signing certificate: %s\n" "$CERT_PATH"
else
    printf "WARNING: no signing certificate. The app starts, but completed documents cannot be sealed.\n"
    printf "         Status: GET /api/certificate-status\n"
fi

# The image has no npm/npx; the Prisma CLI runs with node directly (the migrate task does the same).
printf "Running database migrations\n"
node ../../node_modules/prisma/build/index.js migrate deploy --schema ../../packages/prisma/schema.prisma

printf "Starting server on port %s (health: GET /api/health)\n" "${PORT:-3000}"
HOSTNAME=0.0.0.0 exec node build/server/main.js
