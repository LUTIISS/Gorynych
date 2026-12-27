#!/bin/sh
# The lock of Gorynych: from this Mac Anthropic and OpenAI, or everything, can be reached through a VPN only.
#
# A VPN leads everything into a tunnel, and for macOS a tunnel is an interface of its own. So one rule in the firewall that every Mac has is
# enough: whoever wants to go to these addresses past the tunnel, over the Wi-Fi or a cable itself, is refused, whichever program and whichever
# account it is. Nobody has to notice that the VPN has fallen, so nothing comes too late. The rule only forbids and never allows, so it takes
# nothing away from the rules of a VPN.
#
#   sh lock.sh close agents APP   Anthropic and OpenAI. All the rest of the net stays as it was
#   sh lock.sh close all APP      everything but the devices around and the server of the VPN itself, also the question where a name lives
#   sh lock.sh can agents         whether it could be closed now. Changes nothing, and needs no rights
#   sh lock.sh keep               what macOS does every minute: puts back what somebody else has taken away
#   sh lock.sh open               takes it away, with everything that was written for it
#
# It outlives a restart, and it goes by itself some minutes after the app at APP was thrown away.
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
token=/var/run/$name

# Anthropic has addresses of its own, and says which: https://platform.claude.com/docs/en/api/ip-addresses. The last one belongs to nobody in the
# world. By it the lock is tried, and nobody hears of that.
fixed='160.79.104.0/23 153.61.224.0/22 2607:6bc0::/48 203.0.113.77'
# The others stand behind addresses that change, so these are looked up again and again.
hosts='claude.ai claude.com api.anthropic.com www.anthropic.com downloads.claude.ai chatgpt.com openai.com api.openai.com auth.openai.com
platform.openai.com ws.chatgpt.com ab.chatgpt.com cdn.oaistatic.com persistent.oaistatic.com files.oaiusercontent.com sora.com'
# Everything, without what is around this Mac: a printer, a phone in the same Wi-Fi, whoever hands out the addresses.
everything='0.0.0.0/0 ::/0 !10.0.0.0/8 !172.16.0.0/12 !192.168.0.0/16 !169.254.0.0/16 !224.0.0.0/4 !255.255.255.255 !fe80::/10 !fc00::/7 !ff00::/8'
# By which way it can be told whether there is a VPN at all.
sample=160.79.104.10

# --- what there is ---

# Nothing is sent for it.
is_there_a_tunnel() {
  route -n get "$sample" 2>/dev/null | grep -Eq '^ *interface: (utun|ipsec|ppp)'
}

# The server of the VPN has a way of its own past the tunnel, or there would be no tunnel.
servers_now() {
  is_there_a_tunnel || return 0
  netstat -rn -f inet | awk '
    $NF !~ /^(utun|ipsec|ppp|lo)/ && $3 ~ /G/ && $3 ~ /S/ && $1 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+(\/32)?$/ { sub("/32", "", $1); print $1 }'
}

# Only while the way to them leads through the tunnel: then the question what their addresses are goes the same way.
agents_now() {
  is_there_a_tunnel || return 0
  for host in $hosts; do
    dig +short +time=2 +tries=1 "$host" A "$host" AAAA 2>/dev/null
  done | grep -E '^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9a-f]*:[0-9a-f:]+$' | sort -u
}

# What comes through the pipe goes into the file $1, as lines of "WHEN ADDRESS". Whatever was not seen for a month belongs to somebody else by now.
remember() {
  now=$(date +%s)
  { awk -v now="$now" 'NF { print now, $1 }'; cat "$1" 2>/dev/null; } | sort -rn |
    awk -v old=$((now - 2592000)) '$1 > old && !($2 in had) { had[$2]; print }' > "$1.new"
  mv "$1.new" "$1"
}

# --- what is written ---

# What is closed. The server of the VPN never is: it may even stand at an address that belongs to the others.
write_addresses() {
  {
    if [ "$(cat "$here/scope")" = all ]; then
      printf '%s\n' $everything
    else
      printf '%s\n' $fixed
      awk '{ print $2 }' "$here/agents" 2>/dev/null
    fi
    awk '{ print "!" $2 }' "$here/servers" 2>/dev/null
  } > "$here/addresses.new"
  mv "$here/addresses.new" "$here/addresses"
}

# Everything that leads out of a Mac and is no tunnel, by its name: this firewall knows no "all of this kind". Also some that are not there yet, as
# a cable that is plugged in gets the next number. What only leads to a phone or a watch beside this Mac is not among them.
lines_out() {
  ifconfig -l | tr ' ' '\n' | awk '
    /^(en|bridge|vlan|bond|ap)[0-9]+$/ {
      kind = $0; sub(/[0-9]+$/, "", kind); number = substr($0, length(kind) + 1) + 0
      print; if (!(kind in last) || number > last[kind]) last[kind] = number
    }
    END {
      for (n = 0; n <= last["en"] + 8; n++) print "en" n
      for (kind in last) if (kind != "en") print kind (last[kind] + 1)
      print "bridge0"; print "vlan0"; print "bond0"
    }' | sort -u | paste -sd ' ' -
}

# Succeeds when they are others than before.
write_rules() {
  out=$(lines_out)
  {
    echo "# Gorynych: to these addresses only through a VPN. What this is: \"$here/lock.sh\""
    echo "table <closed> persist file \"$here/addresses\""
    # Whoever is asked for a name stands beside this Mac, and asks others in the open.
    [ "$(cat "$here/scope")" != all ] || echo "block return out quick on { $out } proto { tcp, udp } from any to any port { 53, 853 }"
    echo "block return out quick on { $out } from any to <closed>"
  } > "$here/rules"
  if cmp -s "$here/rules" "$rules"; then rm -f "$here/rules"; return 1; fi
  cat "$here/rules" > "$rules"
  rm -f "$here/rules"
}

# Whoever loads the usual rules anew, as some VPNs do when they are switched off, loads the lock with them.
write_conf() {
  grep -q "^anchor \"$name\"" "$conf" 2>/dev/null && return 0
  { cat "$conf" 2>/dev/null; printf 'anchor "%s"\nload anchor "%s" from "%s"\n' "$name" "$name" "$rules"; } > "$here/pf.conf"
  # A file that macOS itself does not understand would leave this Mac without any rules.
  if pfctl -q -n -f "$here/pf.conf" 2>/dev/null; then cat "$here/pf.conf" > "$conf"; fi
  rm -f "$here/pf.conf"
}

# --- what is in force ---

load() {
  pfctl -q -a "$name" -f "$rules" 2>/dev/null
}

is_on() {
  mark=$(cat "$token" 2>/dev/null)
  [ -n "$mark" ] && pfctl -s References 2>/dev/null | grep -q "$mark" && pfctl -s info 2>/dev/null | grep -q '^Status: Enabled'
}

# The rules of others stay as they are: ours are only added to those that are in force.
put_up() {
  write_conf
  is_on || pfctl -E 2>&1 | sed -n 's/^Token : //p' > "$token"
  if ! pfctl -sr 2>/dev/null | grep -q "^anchor \"$name\""; then
    { pfctl -sr 2>/dev/null; echo "anchor \"$name\" all"; } | pfctl -q -R -f - 2>/dev/null
  fi
  pfctl -a "$name" -sr 2>/dev/null | grep -q '<closed>' || load
}

# At the interface itself, past the tunnel, to the address that belongs to nobody: refused at once, or there is no lock.
holds() {
  past=$(netstat -rn -f inet | awk '$1 == "default" && $NF !~ /^(utun|ipsec|ppp)/ { print $4; exit }')
  # Without any net but the tunnel there is nothing to go past it.
  [ -z "$past" ] || nc -v -z -G 3 -b "$past" 203.0.113.77 443 2>&1 | grep -q refused
}

# --- what can be asked of it ---

can() {
  # Without the VPN nobody could tell whether it goes on working, and the addresses would be asked for past it.
  is_there_a_tunnel || { echo 'no vpn'; return 3; }
  # A VPN whose server nobody can see could not come back through a closed door.
  [ "$1" != all ] || [ -n "$(servers_now)" ] || { echo 'no server'; return 6; }
}

close() {
  can "$1" || return $?
  # Nobody else is at it meanwhile.
  launchctl bootout "system/$name.lock" 2>/dev/null
  echo "$1" > "$here/scope"
  printf '%s\n' "$2" > "$here/app"
  servers_now | remember "$here/servers"
  agents_now | remember "$here/agents"
  touch "$here/looked"
  write_addresses
  write_rules
  put_up
  load
  # It has to hold, and the way through the VPN has to be as open as before. Otherwise all of it goes again.
  if ! holds; then take_away; echo 'does not hold'; return 4; fi
  if ! nc -z -G 8 "$sample" 443 > /dev/null 2>&1; then take_away; echo 'the vpn does not get through'; return 5; fi
  date +%s > "$here/holds"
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
  launchctl bootstrap system "$daemon"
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
  servers_now | remember "$here/servers"
  # An hour is soon enough: whoever changes an address lets the old one live on for a while.
  if [ -z "$(find "$here/looked" -mmin -60 2>/dev/null)" ]; then
    agents_now | remember "$here/agents"
    touch "$here/looked"
  fi
  before=$(cksum < "$here/addresses" 2>/dev/null)
  write_addresses
  if write_rules || [ "$before" != "$(cksum < "$here/addresses")" ]; then load; fi
  if holds; then date +%s > "$here/holds"; else rm -f "$here/holds"; fi
}

take_away() {
  if grep -q "$name" "$conf" 2>/dev/null; then
    grep -v "$name" "$conf" > "$here/pf.conf" && cat "$here/pf.conf" > "$conf"
  fi
  pfctl -q -a "$name" -F all 2>/dev/null
  if pfctl -sr 2>/dev/null | grep -q "^anchor \"$name\""; then
    pfctl -sr 2>/dev/null | grep -v "^anchor \"$name\"" | pfctl -q -R -f - 2>/dev/null
  fi
  mark=$(cat "$token" 2>/dev/null)
  [ -z "$mark" ] || pfctl -q -X "$mark" 2>/dev/null
  rm -f "$rules" "$daemon" "$token"
  rm -rf '/Library/Application Support/Gorynych'
}

open() {
  # When macOS has started this very script, that would be the end of it before its time.
  [ "${1:-}" = 'by hand' ] && launchctl bootout "system/$name.lock" 2>/dev/null
  take_away
  launchctl bootout "system/$name.lock" 2>/dev/null
  return 0
}

if [ "${1:-}" = can ]; then can "${2:-}"; exit $?; fi
[ "$(id -u)" = 0 ] || { echo 'this needs the rights of an administrator' >&2; exit 1; }
case "${1:-} ${2:-}" in
  'close agents' | 'close all') close "$2" "${3:?the path of the app}" ;;
  'keep ') keep ;;
  'open ') open 'by hand' ;;
  *) echo 'can, close agents APP, close all APP, keep or open' >&2; exit 1 ;;
esac
