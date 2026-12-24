#!/bin/zsh
# Builds helpers/tunnel, which keeps the public address, without the parts of Tailscale that it does not use. Prints the
# folder with the program and with the licenses of everything in it. Needs Go.
set -euo pipefail
setopt extended_glob
cd "${0:A:h}/../../helpers/tunnel"

made="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}/tunnel-$(cat *.go go.sum | shasum -a 256 | cut -c1-12)"
if [ ! -f "$made/licenses.txt" ]; then
    # Not needed here, and some of it would be unwelcome: opening ports on the router, sending logs, updating itself.
    without=(
        advertiseexitnode advertiseroutes appconnectors aws bird cachenetmap captiveportal capture clientmetrics clientupdate
        cloud colorable completion connreject dbus debug debugeventbus debugportmapper doctor drive flashappliance
        identityfederation iptables kube linkspeed linuxdnsfight listenrawdisco logtail netlog networkmanager oauthkey
        osrouter outboundproxy portlist portmapper posture qrcodes relayserver remoteconfig resolved routecheck
        runtimemetrics sdnotify ssh synology syslog syspolicy systray taildrop tap tpm useexitnode usermetrics useroutes
        wakeonlan webclient
    )
    tags="ts_omit_${(j:,ts_omit_:)without}"
    mkdir -p "$made"
    CGO_ENABLED=1 GOOS=darwin GOARCH=arm64 go build -tags "$tags" -trimpath -ldflags "-s -w" -o "$made/gorynych-tunnel" . >&2
    go version -m "$made/gorynych-tunnel" | awk '$1 == "dep" { print $2 "@" $3 }' | while read -r module; do
        folder=$(go list -m -f '{{.Dir}}' "${module%@*}")
        print "== $module"
        cat "$folder"/(#i)(license|copying)*(N.)
        print
    done > "$made/licenses.new"
    { print "== The Go standard library"; cat "$(go env GOROOT)/LICENSE" } >> "$made/licenses.new"
    mv "$made/licenses.new" "$made/licenses.txt"
fi
echo "$made"
