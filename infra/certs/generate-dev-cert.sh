#!/usr/bin/env sh
set -eu

# Generates a local self-signed certificate for https://localhost.
# Production must use certificates from the organisation's CA or Let's Encrypt.
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
mkdir -p "$DIR"
if [ -f "$DIR/fullchain.pem" ] && [ -f "$DIR/privkey.pem" ]; then
  echo "Certificate already exists in $DIR"
  exit 0
fi

openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout "$DIR/privkey.pem" \
  -out "$DIR/fullchain.pem" \
  -subj "/C=ZA/ST=Western Cape/L=Cape Town/O=InsureCore Development/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,DNS:*.localhost,IP:127.0.0.1"

chmod 600 "$DIR/privkey.pem"
echo "Created $DIR/fullchain.pem and $DIR/privkey.pem"
