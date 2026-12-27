#!/bin/bash
# Tries the lock (crates/core/src/lock.sh) with the firewall of a real macOS, a tunnel that falls, and the browsers that people have. What counts is
# what tcpdump sees at the interface itself: not one packet may go to Anthropic or OpenAI past the tunnel.
#
# Only on a Mac of GitHub (.github/workflows/lock.yml): it changes where everything on that Mac goes, and nobody sits at it.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only on a Mac of GitHub: this changes the firewall" >&2; exit 1; }
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
name=dev.gorynych
here='/Library/Application Support/Gorynych'
line=$(route -n get default | awk '/interface:/ { print $2 }')
wrong=0

say() { printf '%s\n' "$*" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; }
# is WHAT WANTED GOT
is() {
  if [ "$2" = "$3" ]; then say "| $1 | $3 | |"; else say "| $1 | $3 | **expected $2** |"; wrong=$((wrong + 1)); fi
}
lock() { sudo /bin/sh "$here/lock.sh" "$@"; }

swiftc -O scripts/lock/visit.swift -o "$work/visit" || exit 1

# --- a net, and somebody who counts at the interface what goes past the tunnel ---

theirs() { dig +short +time=2 claude.ai api.anthropic.com chatgpt.com openai.com api.openai.com auth.openai.com ws.chatgpt.com | grep -E '^[0-9.]+$' | sort -u; }
openai=$(theirs | grep -v '^160\.79\.10[45]\.')
filter=$( { echo 160.79.104.0/23; echo 153.61.224.0/22; echo 203.0.113.0/24; echo "$openai"; } | sed 's/^/net /' | paste -sd '|' - | sed 's/|/ or /g')

watch() { sudo tcpdump -i "$line" -n -l --immediate-mode "$filter" > "$work/past" 2> "$work/tcpdump" & sleep 2; }
# How many packets have gone out since then to those addresses.
past() { sleep 1; sudo pkill -x tcpdump; wait 2> /dev/null; grep -cE ' > (160\.79\.10[45]|153\.61|203\.0\.113|'"$(echo "$openai" | paste -sd '|' - | sed 's/\./\\./g')"')' "$work/past"; }

tunnel_up() {
  sudo python3 scripts/lock/tunnel.py 160.79.104.0/23 153.61.224.0/22 203.0.113.0/24 1.1.1.1/32 $(echo "$openai" | sed 's|$|/32|') > "$work/tunnel" 2>&1 &
  for _ in $(seq 50); do grep -q '^utun' "$work/tunnel" && return; sleep 0.1; done
  cat "$work/tunnel"; exit 1
}
tunnel_down() { sudo pkill -9 -f scripts/lock/tunnel.py; }

# --- everybody who may want to go there ---

visit() {
  case $1 in
    curl) curl -sS -o /dev/null -m 8 -w '%{http_code}' "$2" 2>&1 | tail -1 ;;
    root) sudo curl -sS -o /dev/null -m 8 -w '%{http_code}' "$2" 2>&1 | tail -1 ;;
    macOS) "$work/visit" "$2" ;;
    QUIC) "$work/visit" --quic "$2" ;;
    Chrome) '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' --headless=new --disable-gpu --user-data-dir="$work/chrome" --timeout=8000 --dump-dom "$2" 2> /dev/null | wc -c ;;
    Safari) open -g -a Safari "$2"; sleep 10; pkill -x Safari; echo shown ;;
    ping) ping -c 2 -t 4 "$(echo "$2" | sed 's|https://||')" 2>&1 | tail -2 | head -1 ;;
  esac
}
everybody='curl root macOS QUIC Chrome Safari ping'

say "macOS $(sw_vers -productVersion), out over $line"
say ''
say '| what | | |'
say '| --- | --- | --- |'

# --- without the lock ---

now() { { sudo pfctl -sr 2> /dev/null; sudo pfctl -s info 2> /dev/null | head -1 | awk '{ print $1, $2 }'; shasum /etc/pf.conf; } | paste -sd ' ' -; }
before=$(now)
for one in $everybody; do
  watch
  said=$(visit "$one" https://claude.ai; visit "$one" https://chatgpt.com)
  count=$(past)
  is "without the lock, $one goes past" yes "$([ "$count" -gt 0 ] && echo yes || echo "no")"
  echo "$one: $count packets; $said"
done

# --- it is put up, and only while there is a tunnel ---

put_there() { sudo install -d -o root -g wheel -m 755 "$here"; sudo install -o root -g wheel -m 755 crates/core/src/lock.sh "$here/lock.sh"; }
put_there
lock close /Applications/Safari.app; is 'without a VPN it is not put up' 3 $?
is 'and nothing is written for it' no "$([ -e /etc/pf.anchors/$name ] && echo yes || echo no)"
tunnel_up
time lock close /Applications/Safari.app; is 'with a VPN it is' 0 $?
sudo pfctl -sr 2> /dev/null; sudo pfctl -a $name -sr 2> /dev/null; sudo pfctl -a $name -t agents -T show 2> /dev/null | head -40; tail -4 /etc/pf.conf
is 'through the VPN one gets there' yes "$(nc -z -G 5 160.79.104.10 443 > /dev/null 2>&1 && echo yes || echo no)"

# --- the VPN falls ---

watch
tunnel_down
for one in $everybody; do
  said=$(visit "$one" https://claude.ai; visit "$one" https://chatgpt.com)
  echo "$one: $said"
done
is 'the VPN has fallen, and past it went' 0 "$(past)"
head -20 "$work/past"
is 'all the rest of the net is there' 200 "$(visit curl https://example.com)"
is 'also for what macOS itself loads' came "$(visit macOS https://example.com | cut -d' ' -f1)"

# --- somebody else is at the firewall ---

quiet() { watch; visit curl https://claude.ai > /dev/null; visit macOS https://chatgpt.com > /dev/null; past; }
sudo pfctl -q -F all -f /etc/pf.conf 2> /dev/null
is 'another program loads the usual rules anew, and past it went' 0 "$(quiet)"
sudo pfctl -q -d 2> /dev/null; sleep 65
is 'another program switches the firewall off, and a minute later past it went' 0 "$(quiet)"
grep -v "$name" /etc/pf.conf | sudo tee /etc/pf.conf.new > /dev/null; sudo mv /etc/pf.conf.new /etc/pf.conf; sudo pfctl -q -F all -f /etc/pf.conf 2> /dev/null; sleep 20
is 'an update writes the file anew, and soon after past it went' 0 "$(quiet)"

# --- it is taken away ---

left() { ls -d "$here" /etc/pf.anchors/$name /Library/LaunchDaemons/$name.lock.plist /var/run/$name 2> /dev/null; }
lock open; is 'it is taken away' 0 $?
is 'and all is as it was' "$before" "$(now)"
is 'nothing is left of it' '' "$(left)"

put_there; tunnel_up
lock close /Applications/Nobody.app; is 'it is put up once more' 0 $?
for _ in $(seq 5); do lock keep; done
is 'the app was thrown away, and the lock has gone with it' '' "$(left)"
is 'here too all is as it was' "$before" "$(now)"
tunnel_down

# --- the same rules under the name of Apple ---

if [ "${EXPLORE:-}" ]; then
  tunnel_up
  printf 'table <agents> { 160.79.104.0/23 %s }\nblock return out quick on en from any to <agents>\n' "$(echo $openai)" > "$work/rules"
  sudo pfctl -E 2>&1 | grep Token; sudo pfctl -a com.apple/gorynych -f "$work/rules" 2>&1 | tail -1; sudo pfctl -a com.apple/gorynych -sr 2> /dev/null
  tunnel_down
  for one in $everybody; do
    watch
    said=$(visit "$one" https://claude.ai; visit "$one" https://chatgpt.com)
    say "| under com.apple, $one | $(past) packets | $said |"
  done
fi

say ''
[ "$wrong" = 0 ] && say 'All as it should be.' || say "**$wrong are not as they should be.**"
exit "$([ "$wrong" = 0 ] && echo 0 || echo 1)"
