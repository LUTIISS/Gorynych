#!/bin/zsh
# Takes the password of our certificate away from the certificate. To be started by the person whose key it is, and by nobody else:
#
#     packaging/macos/keep-key.sh [FOLDER FOR A SECOND COPY]
#
# As certificate.sh leaves them they lie side by side, so whoever gets into this account could sign an app that every Gorynych takes for an
# update. Afterwards the password is in the keychain of macOS, and macOS asks before anybody reads it: every release waits for one press of the
# person (bundle.sh). The certificate itself is of no use without it. A copy of it can lie on another drive, for the day this one breaks.
#
# Nothing is shown on the way. The file with the password goes only after the certificate was opened with what the keychain gives back.
set -euo pipefail

signing="${GORYNYCH_SIGNING:-$HOME/.config/gorynych-signing}"
item=gorynych-signing
# Without a name behind -T macOS trusts nobody with it, not even the program that has put it there.
trusted=(-T "")
# For trying this out with a pretended key: a keychain of its own, which asks nobody.
keychain=()
[ -z "${GORYNYCH_KEYCHAIN:-}" ] || { keychain=("$GORYNYCH_KEYCHAIN"); trusted=(-A) }
p12=("$signing"/*.p12(N))
[ ${#p12} -eq 1 ] || { echo "There has to be one certificate in $signing."; exit 1 }

if [ -f "$signing/password" ]; then
    # Through the input and the environment, never as a word of a command: those can be read by every program of this Mac.
    security -i <<COMMANDS
add-generic-password -U -a "$USER" -s "$item" -l "Gorynych: the key for releases" ${(j: :)${(qqq)trusted}} -w "$(<"$signing/password")" ${(j: :)${(qqq)keychain}}
COMMANDS
    echo "macOS asks now whether the password may be read. The same question comes before every release."
    echo "Type the password of this Mac and press “Allow”. Not “Always Allow”, or nobody will ask any more."
    kept=$(security find-generic-password -s "$item" -w "${keychain[@]}") || { echo "Not allowed. Nothing was changed, the file is still there."; exit 1 }
    KEPT="$kept" /usr/bin/openssl pkcs12 -in "${p12[1]}" -passin env:KEPT -noout 2> /dev/null \
        || { echo "The certificate does not open with what the keychain has given back, so the file stays."; exit 1 }
    rm "$signing/password"
    echo "The password is in the keychain now, and in no file."
else
    echo "There is no password beside the certificate."
fi

if [ $# -gt 0 ]; then
    mkdir -p "$1"
    [ -e "$1/${p12[1]:t}" ] || cp "${p12[1]}" "$1/"
    cmp "${p12[1]}" "$1/${p12[1]:t}"
    echo "A second copy of the certificate lies in $1. It opens only with the password, so keep that in your password manager as well:"
    echo "in “Keychain Access” it is called “Gorynych: the key for releases”."
fi
