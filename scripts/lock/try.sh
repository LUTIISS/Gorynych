#!/bin/bash
# Tries the lock (crates/core/src/lock.sh) with the firewall of a real macOS, a tunnel that falls, and the browsers that people have. What counts is
# what tcpdump sees at the interface itself: past the tunnel not one packet may go where the lock is closed.
#
# Only on a Mac of GitHub (.github/workflows/lock.yml): it changes where everything on that Mac goes, and nobody sits at it.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only on a Mac of GitHub: this changes the firewall" >&2; exit 1; }
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
name=dev.gorynych
here='/Library/Application Support/Gorynych'
line=$(route -n get default | awk '/interface:/ { print $2 }')
router=$(route -n get default | awk '/gateway:/ { print $2 }')
own=$(ipconfig getifaddr "$line")
# Where the VPN would have its server. Nobody lives there.
server=198.51.100.9
wrong=0

say() { printf '%s\n' "$*" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; }
# is WHAT WANTED GOT
is() {
  if [ "$2" = "$3" ]; then say "| $1 | $3 | |"; else say "| $1 | $3 | **expected $2** |"; wrong=$((wrong + 1)); fi
}

swiftc -O scripts/lock/visit.swift -o "$work/visit" || exit 1

# --- the lock, as the app puts it there ---

put_there() { sudo install -d -o root -g wheel -m 755 "$here"; sudo install -o root -g wheel -m 755 crates/core/src/lock.sh "$here/lock.sh"; }
lock() { sudo /bin/sh "$here/lock.sh" "$@"; }
left() { ls -d "$here" /etc/pf.anchors/$name /Library/LaunchDaemons/$name.lock.plist /var/run/$name 2> /dev/null; }
now() { { sudo pfctl -sr 2> /dev/null; sudo pfctl -s info 2> /dev/null | head -1 | awk '{ print $1, $2 }'; shasum /etc/pf.conf; } | paste -sd ' ' -; }

# --- somebody who counts at the interface what goes past the tunnel ---

theirs() { dig +short +time=2 claude.ai api.anthropic.com chatgpt.com openai.com api.openai.com auth.openai.com ws.chatgpt.com | grep -E '^[0-9.]+$' | sort -u; }
openai=$(theirs | grep -v '^160\.79\.10[45]\.')
to_agents="src host $own and ( net 160.79.104.0/23 or net 153.61.224.0/22 or net 203.0.113.0/24 $(printf ' or host %s' $openai) )"
to_all="src host $own and not ( dst net 10.0.0.0/8 or dst net 172.16.0.0/12 or dst net 192.168.0.0/16 or dst net 224.0.0.0/4 or dst host $server )"

watch() { sudo tcpdump -i "$line" -n -l --immediate-mode "$1" > "$work/past" 2> "$work/tcpdump" & sleep 2; }
past() { sleep 1; sudo pkill -x tcpdump; wait 2> /dev/null; grep -c ' > ' "$work/past"; }

tunnel_up() {
  sudo python3 scripts/lock/tunnel.py 160.79.104.0/23 153.61.224.0/22 203.0.113.0/24 1.1.1.1/32 $(printf '%s/32 ' $openai) > "$work/tunnel" 2>&1 &
  for _ in $(seq 50); do grep -q '^utun' "$work/tunnel" && return; sleep 0.1; done
  cat "$work/tunnel"; exit 1
}
tunnel_down() { sudo pkill -9 -f scripts/lock/tunnel.py; }

# --- everybody who may want to go somewhere ---

visit() {
  case $1 in
    curl) curl -sS -o /dev/null -m 6 -w '%{http_code}' "$2" 2>&1 | tail -1 ;;
    root) sudo curl -sS -o /dev/null -m 6 -w '%{http_code}' "$2" 2>&1 | tail -1 ;;
    macOS) "$work/visit" "$2" ;;
    QUIC) "$work/visit" --quic "$2" ;;
    Chrome) '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' --headless=new --disable-gpu --user-data-dir="$work/chrome" --timeout=6000 --dump-dom "$2" 2> /dev/null | wc -c | tr -d ' ' ;;
    Safari) open -g -a Safari "$2"; sleep 8; pkill -x Safari; echo shown ;;
    ping) ping -c 2 -t 4 "$(echo "$2" | sed 's|https://||')" 2>&1 | tail -2 | head -1 ;;
  esac
}
everybody='curl root macOS QUIC Chrome Safari ping'

say "macOS $(sw_vers -productVersion), out over $line"
say ''
say '| what | | |'
say '| --- | --- | --- |'

# --- without the lock ---

before=$(now)
for one in $everybody; do
  watch "$to_agents"
  said=$(visit "$one" https://claude.ai; visit "$one" https://chatgpt.com)
  count=$(past)
  is "without the lock $one gets to Anthropic and OpenAI" yes "$([ "$count" -gt 0 ] && echo yes || echo no)"
  echo "$one: $count packets; $said"
done

# --- Anthropic and OpenAI are closed, and only while there is a tunnel ---

put_there
lock close agents /Applications/Safari.app; is 'without a VPN nothing is closed' 3 $?
is 'and nothing is written for it' no "$([ -e /etc/pf.anchors/$name ] && echo yes || echo no)"
tunnel_up
/bin/sh crates/core/src/lock.sh can agents; is 'with a VPN it could be, and one can ask that without any rights' 0 $?
time lock close agents /Applications/Safari.app; is 'Anthropic and OpenAI are closed' 0 $?
sudo pfctl -sr 2> /dev/null; sudo pfctl -a $name -sr 2> /dev/null | head -3; sudo pfctl -a $name -t closed -T show 2> /dev/null | head -40; tail -3 /etc/pf.conf
is 'through the VPN one gets there' yes "$(nc -z -G 5 160.79.104.10 443 > /dev/null 2>&1 && echo yes || echo no)"

watch "$to_agents"
tunnel_down
for one in $everybody; do echo "$one: $(visit "$one" https://claude.ai; visit "$one" https://chatgpt.com)"; done
is 'the VPN has fallen, and so many packets went past it' 0 "$(past)"
head -20 "$work/past"
is 'all the rest of the net is there' 200 "$(visit curl https://example.com)"
is 'also for what macOS itself loads' came "$(visit macOS https://example.com | cut -d' ' -f1)"

# --- somebody else is at the firewall ---

quiet() { watch "$to_agents"; visit curl https://claude.ai > /dev/null; visit macOS https://chatgpt.com > /dev/null; past; }
sudo pfctl -q -F all -f /etc/pf.conf 2> /dev/null
is 'another program loads the usual rules anew, and then went past it' 0 "$(quiet)"
sudo pfctl -q -d 2> /dev/null; sleep 65
is 'another program switches the firewall off, and a minute later went past it' 0 "$(quiet)"
grep -v "$name" /etc/pf.conf | sudo tee /etc/pf.conf.new > /dev/null; sudo mv /etc/pf.conf.new /etc/pf.conf; sudo pfctl -q -F all -f /etc/pf.conf 2> /dev/null; sleep 25
is 'an update writes the file anew, and soon after went past it' 0 "$(quiet)"
is 'it says itself that it holds' yes "$([ -n "$(find "$here/holds" -mmin -2 2> /dev/null)" ] && echo yes || echo no)"

# --- the whole net is closed ---

tunnel_up
lock close all /Applications/Safari.app; is 'a VPN whose server nobody can see could not come back' 6 $?
sudo route -q -n add -host $server "$router" > /dev/null
time lock close all /Applications/Safari.app; is 'the whole net is closed' 0 $?
# What was open before the lock is cut off now, and says goodbye once, without a word in it.
sleep 5
sudo pfctl -a $name -sr 2> /dev/null | wc -l; sudo pfctl -a $name -t closed -T show 2> /dev/null
watch "$to_all"
tunnel_down
for one in $everybody; do echo "$one: $(visit "$one" https://example.com)"; done
echo "a name: $(dig +short +time=2 +tries=1 apple.com 2>&1 | head -1)"
is 'the VPN has fallen, and so many packets went out at all' 0 "$(past)"
head -20 "$work/past"
# This router answers no ping, so it only counts whether somebody gets to it.
watch "icmp and dst host $router"
ping -c 1 -t 2 "$router" > /dev/null 2>&1
is 'one gets to the router beside this Mac' yes "$([ "$(past)" -gt 0 ] && echo yes || echo no)"
watch "dst host $server"
nc -u -w 1 $server 51820 <<< 'hello' > /dev/null 2>&1; nc -z -G 1 $server 443 > /dev/null 2>&1
is 'the VPN can get to its server' yes "$([ "$(past)" -gt 0 ] && echo yes || echo no)"
tunnel_up
is 'it is back, and one gets through' yes "$(nc -z -G 5 160.79.104.10 443 > /dev/null 2>&1 && echo yes || echo no)"
tunnel_down
sudo route -q -n delete -host $server > /dev/null

# --- it is taken away ---

lock open; is 'it is taken away' 0 $?
is 'and all is as it was' "$before" "$(now)"
is 'nothing is left of it' '' "$(left)"
is 'and the net is there' 200 "$(visit curl https://example.com)"

put_there; tunnel_up
lock close agents /Applications/Nobody.app; is 'it is closed once more, for an app' 0 $?
for _ in $(seq 5); do lock keep; done
is 'the app was thrown away, and the lock has gone with it' '' "$(left)"
is 'here too all is as it was' "$before" "$(now)"
tunnel_down

say ''
[ "$wrong" = 0 ] && say 'All as it should be.' || say "**$wrong are not as they should be.**"
exit "$([ "$wrong" = 0 ] && echo 0 || echo 1)"
