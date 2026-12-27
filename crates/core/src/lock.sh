#!/bin/sh
# The lock of Gorynych: from this Mac Anthropic and OpenAI can be reached through a VPN only.
#
# A VPN leads everything into a tunnel, and for macOS a tunnel is an interface of its own. So one rule in the firewall that every Mac has is
# enough: whoever wants to go to these addresses past the tunnel, over the Wi-Fi or a cable itself, is refused, whichever program and whichever
# account it is. Nobody has to notice that the VPN has fallen, so nothing comes too late. All the rest of the net stays as it was.
#
#   sh lock.sh close APP   puts it up. It outlives a restart, and it goes by itself some minutes after the app at APP was thrown away
#   sh lock.sh keep        what macOS does every minute: puts back what somebody else has taken away
#   sh lock.sh open        takes it away, with everything that was written for it
#
# It writes two lines at the end of /etc/pf.conf, /etc/pf.anchors/dev.gorynych, /Library/LaunchDaemons/dev.gorynych.lock.plist, and into the
# folder in which it lies itself. Nothing listens anywhere, and nobody can ask it for anything.

set -u
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
umask 022

name=dev.gorynych
here='/Library/Application Support/Gorynych'
conf=/etc/pf.conf
rules=/etc/pf.anchors/$name
daemon=/Library/LaunchDaemons/$name.lock.plist

# Anthropic has addresses of its own, and says which: https://platform.claude.com/docs/en/api/ip-addresses. The last one belongs to nobody in the
# world. By it the lock is tried, and nobody hears of that.
fixed='160.79.104.0/23 153.61.224.0/22 2607:6bc0::/48 203.0.113.77'
# The others stand behind addresses that change, so these are looked up again and again.
hosts='claude.ai claude.com api.anthropic.com www.anthropic.com downloads.claude.ai chatgpt.com openai.com api.openai.com auth.openai.com
platform.openai.com ws.chatgpt.com ab.chatgpt.com cdn.oaistatic.com persistent.oaistatic.com files.oaiusercontent.com sora.com'

# Which way something would take that is meant for this address. Nothing is sent for it.
way_to() {
  case $1 in *:*) kind=-inet6 ;; *) kind=-inet ;; esac
  route -n get $kind "$1" 2>/dev/null
}

goes_through_a_tunnel() {
  way_to "$1" | grep -Eq '^ *interface: (utun|ipsec|ppp)'
}

# The server of the VPN has a way of its own past the tunnel, or there would be none. It may stand at an address that we would close.
is_the_vpn_itself() {
  case $1 in *:*) kind=inet6 ;; *) kind=inet ;; esac
  netstat -rn -f $kind | awk -v one="$1" -v whole="/$([ $kind = inet ] && echo 32 || echo 128)" '
    ($1 == one || $1 == one whole) && $3 ~ /S/ && $NF !~ /^(utun|ipsec|ppp)/ { found = 1 } END { exit !found }'
}

# Only while the way to them leads through the tunnel: then the question what their addresses are goes the same way.
look_up() {
  goes_through_a_tunnel 160.79.104.10 || return 0
  now=$(date +%s)
  for host in $hosts; do
    dig +short +time=2 +tries=1 "$host" A "$host" AAAA 2>/dev/null
  done | grep -E '^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$' | sort -u | while read -r one; do
    is_the_vpn_itself "$one" || echo "$now $one"
  done > "$here/new"
  # Whatever was not seen for a month belongs to somebody else by now.
  [ -s "$here/new" ] && cat "$here/new" "$here/seen" 2>/dev/null | sort -rn |
    awk -v old=$((now - 2592000)) '$1 > old && !($2 in had) { had[$2]; print }' > "$here/seen.new" && mv "$here/seen.new" "$here/seen"
  rm -f "$here/new"
  write_addresses
  pfctl -q -a "$name" -t agents -T replace -f "$here/addresses" 2>/dev/null
}

write_addresses() {
  { printf '%s\n' $fixed; awk '{ print $2 }' "$here/seen" 2>/dev/null; } > "$here/addresses.new"
  mv "$here/addresses.new" "$here/addresses"
}

write_rules() {
  cat > "$rules" << EOF
# Gorynych: to these addresses only through a VPN. What this is: "$here/lock.sh"
table <agents> persist file "$here/addresses"
block return out quick on { en, bridge, vlan, bond, ap, pdp_ip } from any to <agents>
EOF
}

# Whoever loads the usual rules anew, as some VPNs do when they are switched off, loads the lock with them.
write_conf() {
  grep -q "^anchor \"$name\"" "$conf" 2>/dev/null && return 0
  { cat "$conf" 2>/dev/null; printf 'anchor "%s"\nload anchor "%s" from "%s"\n' "$name" "$name" "$rules"; } > "$here/pf.conf"
  # A file that macOS itself does not understand would leave this Mac without any rules.
  if pfctl -q -n -f "$here/pf.conf" 2>/dev/null; then cat "$here/pf.conf" > "$conf"; fi
  rm -f "$here/pf.conf"
}

# The rules of others stay as they are: only ours are added to those that are in force.
put_up() {
  write_conf
  [ -s "$rules" ] || write_rules
  [ -s "$here/addresses" ] || write_addresses
  mark=$(cat /var/run/$name 2>/dev/null)
  if [ -z "$mark" ] || ! pfctl -s References 2>/dev/null | grep -q "$mark" || ! pfctl -s info 2>/dev/null | grep -q '^Status: Enabled'; then
    pfctl -E 2>&1 | sed -n 's/^Token : //p' > /var/run/$name
  fi
  if ! pfctl -sr 2>/dev/null | grep -q "^anchor \"$name\""; then
    { pfctl -sr 2>/dev/null; echo "anchor \"$name\" all"; } | pfctl -q -R -f - 2>/dev/null
  fi
  pfctl -a "$name" -sr 2>/dev/null | grep -q '<agents>' || pfctl -q -a "$name" -f "$rules" 2>/dev/null
}

# At the interface itself, past the tunnel, to the address that belongs to nobody: refused at once, or there is no lock.
holds() {
  past=$(netstat -rn -f inet | awk '$1 == "default" && $NF !~ /^(utun|ipsec|ppp)/ { print $4; exit }')
  # Without any net but the tunnel there is nothing to go past it.
  [ -z "$past" ] || nc -v -z -G 3 -b "$past" 203.0.113.77 443 2>&1 | grep -q refused
}

keep() {
  app=$(cat "$here/app" 2>/dev/null)
  # The app changes its place for a moment when it is renewed, and a drive may be away.
  if [ -n "$app" ] && [ ! -e "$app" ] && [ -d "$(dirname "$app")" ]; then
    echo gone >> "$here/gone"
    if [ "$(wc -l < "$here/gone")" -ge 5 ]; then open; return; fi
  else
    rm -f "$here/gone"
  fi
  put_up
  [ -n "$(find "$here/looked" -mmin -60 2>/dev/null)" ] || { look_up; touch "$here/looked"; }
  if holds; then date +%s > "$here/holds"; else rm -f "$here/holds"; fi
}

close() {
  # Without the VPN nobody could tell whether it goes on working, and the addresses would be asked for past it.
  goes_through_a_tunnel 160.79.104.10 || { echo 'no vpn'; return 3; }
  printf '%s\n' "$1" > "$here/app"
  write_addresses
  write_rules
  put_up
  look_up
  touch "$here/looked"
  cat > "$daemon" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$name.lock</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>$here/lock.sh</string><string>keep</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>WatchPaths</key><array><string>/private/var/run/resolv.conf</string><string>/private/etc/pf.conf</string></array>
</dict>
</plist>
EOF
  # It has to hold, and the way through the VPN has to be as open as before. Otherwise all of it goes again.
  if ! holds; then open; echo 'does not hold'; return 4; fi
  if ! nc -z -G 8 160.79.104.10 443 > /dev/null 2>&1; then open; echo 'the vpn does not get through'; return 5; fi
  date +%s > "$here/holds"
  launchctl bootout "system/$name.lock" 2>/dev/null
  launchctl bootstrap system "$daemon"
}

open() {
  if grep -q "$name" "$conf" 2>/dev/null; then
    grep -v "$name" "$conf" > "$here/pf.conf" && cat "$here/pf.conf" > "$conf"
  fi
  pfctl -q -a "$name" -F all 2>/dev/null
  if pfctl -sr 2>/dev/null | grep -q "^anchor \"$name\""; then
    pfctl -sr 2>/dev/null | grep -v "^anchor \"$name\"" | pfctl -q -R -f - 2>/dev/null
  fi
  mark=$(cat /var/run/$name 2>/dev/null)
  [ -z "$mark" ] || pfctl -q -X "$mark" 2>/dev/null
  rm -f "$rules" "$daemon" /var/run/$name
  rm -rf '/Library/Application Support/Gorynych'
  # The last word: it ends this very script when macOS has started it.
  launchctl bootout "system/$name.lock" 2>/dev/null
  return 0
}

[ "$(id -u)" = 0 ] || { echo 'this needs the rights of an administrator' >&2; exit 1; }
case ${1:-} in
  close) close "${2:?the path of the app}" ;;
  keep) keep ;;
  open) open ;;
  *) echo 'close APP, keep or open' >&2; exit 1 ;;
esac
