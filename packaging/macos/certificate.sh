#!/bin/zsh
# Makes the certificate that signs the app, once. It stays on this Mac, outside the repository.
#
# macOS remembers permissions by signature. An ad-hoc signature is new in every build, so macOS would ask again after
# every update. A certificate of our own keeps them, even though Apple does not know it. Whoever has it can make an app
# that inherits the permissions of this one, so it stays private.
set -euo pipefail

signing="${FUGUE_SIGNING:-$HOME/.config/shtab-signing}"
if [ -e "$signing/shtab.p12" ]; then
    echo "There is a certificate in $signing already. A new one would make macOS ask for every permission again."
    exit 0
fi
umask 077
mkdir -p "$signing"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The openssl of macOS and not a newer one: `security` does not read what the newer ones write.
/usr/bin/openssl rand -hex 24 | tr -d '\n' > "$signing/password"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -sha256 -config /dev/stdin \
    -keyout "$work/key.pem" -out "$signing/cert.pem" 2> /dev/null <<'CONFIG'
[req]
distinguished_name = name
x509_extensions = use
prompt = no
[name]
CN = Shtab Local Signing
[use]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
CONFIG
/usr/bin/openssl pkcs12 -export -name "Shtab Local Signing" -inkey "$work/key.pem" -in "$signing/cert.pem" \
    -out "$signing/shtab.p12" -passout "file:$signing/password"
echo "Made a certificate in $signing"
