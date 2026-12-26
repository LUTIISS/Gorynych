#!/bin/bash
# film.sh FOLDER: what a Mac of GitHub can show and let be filmed. Only there (.github/workflows/desktop.yml): it changes the size of the screen
# and moves the pointer.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "Only on a Mac that nobody uses."; exit 1; }
out=${1:?}
mkdir -p "$out"
exec > >(tee "$out/said.txt") 2>&1

sw_vers
system_profiler SPDisplaysDataType
brew install displayplacer cliclick ffmpeg > /dev/null 2>&1
displayplacer list
screencapture -x "$out/1-as-it-is.png"
id=$(displayplacer list | sed -n 's/^Persistent screen id: //p' | head -1)
for size in "1280x800 scaling:on" "1440x900 scaling:on" "1920x1080 scaling:on" "2560x1600" "1920x1200" "1920x1080"; do
  echo "== $size"
  displayplacer "id:$id res:$size" && screencapture -x "$out/2-${size// /-}.png" && sips -g pixelWidth -g pixelHeight "$out/2-${size// /-}.png" | tail -2
done
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
cliclick m:200,200 && cliclick p
screencapture -v -V 4 -x "$out/3-film.mov" &
sleep 1; cliclick -e 400 m:700,400
wait
ffprobe -v error -show_entries stream=width,height,avg_frame_rate,nb_frames,codec_name -of default=nw=1 "$out/3-film.mov"
sysctl hw.ncpu hw.memsize
