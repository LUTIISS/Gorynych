#!/bin/zsh
# Makes every icon from the drawings beside this script. Needs rsvg-convert (brew install librsvg).
set -euo pipefail
cd "${0:A:h}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
draw() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }

mkdir "$work/icon.iconset"
for size in 16 32 128 256 512; do
    from=$([ $size -le 32 ] && echo mark-small.svg || echo mark.svg)
    double=$([ $size -le 16 ] && echo mark-small.svg || echo mark.svg)
    draw "$from" $size "$work/icon.iconset/icon_${size}x${size}.png"
    draw "$double" $((size * 2)) "$work/icon.iconset/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$work/icon.iconset" -o ../macos/icon.icns

for bar in menu-bar menu-bar-busy menu-bar-needed; do
    draw $bar.svg 36 ../../apps/mac/icons/$bar.png
done

web=../../web/public/icons
cp tab.svg "$web/icon.svg"
draw phone.svg 180 "$web/apple-touch-icon.png"
draw phone.svg 192 "$web/icon-192.png"
draw phone.svg 512 "$web/icon-512.png"
draw phone.svg 512 "$web/icon-maskable-512.png"

# Those that can be chosen instead: for the Dock, for the settings, and without corners for a phone, which cuts its own.
mkdir -p ../../apps/mac/icons/dock "$web/choice"
cp mark.svg "$web/choice/heads.svg"
for one in choice/*.svg; do
    name=${one:t:r}
    draw $one 512 ../../apps/mac/icons/dock/$name.png
    cp $one "$web/choice/"
    sed -e 's/viewBox="0 0 1024 1024"/viewBox="100 100 824 824"/' -e 's/ rx="18[46]"//' -e '/fill="none" stroke=/d' $one > "$work/$name.svg"
    draw "$work/$name.svg" 180 "$web/choice/$name.png"
done
