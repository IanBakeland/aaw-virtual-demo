#!/bin/sh
# Shows what the Quest wearer sees, live in a window on this Mac: one eye, cropped to the middle of the lens.
#   ./quest-mirror.sh          over USB or Wi-Fi, and keeps it running (a watchdog: see below)
#   ./quest-mirror.sh usb      over the cable only
#   ./quest-mirror.sh install  puts a "Quest Cast" icon on the Desktop: click to start; click again to stop or
#                              bring the window forward
# Wi-Fi: with the cable in once, it switches the Quest to Wi-Fi debugging and remembers its address, so the cable
# can go; again after the Quest restarts or changes network (both on the same network as the Mac or reachable).
# Watchdog: it never stops on its own. The Quest's recording ends every 3 minutes, a headset nobody wears sleeps
# and sends nothing, Wi-Fi drops: each time it waits, reconnects and opens the window again (in front).
# Needs adb (developer mode on the Quest) and ffplay (brew install ffmpeg). (scrcpy 5 can't capture the Quest 2:
# its OS rejects scrcpy's screen capture, "Wrong number of arguments"; adb screenrecord works.)
ADB=${ADB:-$(command -v adb || echo ~/Library/Android/sdk/platform-tools/adb)}
FFPLAY=${FFPLAY:-$(command -v ffplay || echo /opt/homebrew/bin/ffplay)}
CROP=${CROP:-1730:974:1934:450}   # w:h:x:y of the right eye on the 3664×1920 display
IPF="$HOME/.quest-ip"             # the Quest's last Wi-Fi address
HERE=$(cd "$(dirname "$0")" && pwd)

if [ "$1" = install ]; then       # the Desktop icon: a small AppleScript app with the Data Web icon
  APP="$HOME/Desktop/Quest Cast.app" SP=$(mktemp -d)
  cat > "$SP/cast.applescript" <<EOF
set mirror to quoted form of "$HERE/quest-mirror.sh"
if (do shell script "pgrep -f '[q]uest-mirror.sh' >/dev/null && echo on || echo off") is "on" then
  set r to button returned of (display dialog "De Quest-casting staat aan." buttons {"Stop", "Toon venster"} default button "Toon venster" with title "Quest Cast")
  if r is "Stop" then
    do shell script "pkill -f '[q]uest-mirror.sh'; pkill -f '[w]indow_title Quest'; pkill -f '[e]xec-out screenrecord'; true"
  else
    tell application "System Events" to if exists (process "ffplay") then set frontmost of process "ffplay" to true
  end if
else
  do shell script mirror & " > ~/Library/Logs/quest-mirror.log 2>&1 &"
end if
EOF
  rm -rf "$APP" && osacompile -o "$APP" "$SP/cast.applescript"
  mkdir "$SP/i.iconset"   # the app's icon from icons/icon-512.png
  for s in 16 32 128 256 512; do
    sips -z $s $s "$HERE/icons/icon-512.png" --out "$SP/i.iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "$HERE/icons/icon-512.png" --out "$SP/i.iconset/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SP/i.iconset" -o "$APP/Contents/Resources/applet.icns"
  # the new icon breaks osacompile's signature, and an unsigned app doesn't start on Apple silicon: sign it again
  # (ad hoc; Desktop files carry extended attributes that codesign refuses, so clear those first)
  xattr -cr "$APP" && codesign --force --deep -s - "$APP" && touch "$APP"
  rm -rf "$SP"
  echo "On the Desktop: Quest Cast. (Log: ~/Library/Logs/quest-mirror.log)"
  exit 0
fi

note() { echo "$1" >&2; osascript -e "display notification \"$1\" with title \"Quest Cast\"" >/dev/null 2>&1; }
usb() { "$ADB" -d get-state >/dev/null 2>&1; }
# adb connect to an address from another network hangs for minutes: give it 3 s (macOS has no `timeout`)
link() { "$ADB" connect "$1:5555" >/dev/null 2>&1 & c=$!; ( sleep 3; kill $c 2>/dev/null ) & wait $c 2>/dev/null; }
# which Quest to record from (sets S); 1 when none can be reached right now
connect() {
  if [ "$1" != usb ]; then
    IP=$(cat "$IPF" 2>/dev/null)
    [ -n "$IP" ] && link "$IP"
    if [ -n "$IP" ] && "$ADB" -s "$IP:5555" get-state 2>/dev/null | grep -q '^device'; then S="-s $IP:5555"; return 0; fi
    if usb; then   # on the cable but not on Wi-Fi yet: switch it to Wi-Fi (restarts its debugging), remember it
      IP=$("$ADB" -d shell ip -f inet addr show wlan0 | awk '/inet /{sub(/\/.*/, "", $2); print $2}')
      if [ -n "$IP" ]; then
        echo "$IP" > "$IPF"
        "$ADB" -d tcpip 5555 >/dev/null
        for i in 1 2 3 4 5 6 7 8 9 10; do
          sleep 1; link "$IP"
          "$ADB" -s "$IP:5555" get-state 2>/dev/null | grep -q '^device' && { note "Wi-Fi on ($IP): the cable can go"; S="-s $IP:5555"; return 0; }
        done
      fi
    fi
  fi
  usb && { S=-d; return 0; }
  return 1
}
awake() { "$ADB" $S shell dumpsys power 2>/dev/null | grep -q 'mWakefulness=Awake'; }

# One endless video stream: the Quest's recordings back to back (each ends after 3 minutes), and while the headset
# sleeps (nobody wears it: a recording then crashes at once) or can't be reached, nothing: the window keeps its last
# picture and carries on when it wakes. Only one window, never closed by this script.
stream() {
  said=
  while :; do
    if connect "$1" && awake; then
      said=
      t=$(date +%s)
      "$ADB" $S exec-out screenrecord --output-format=h264 --bit-rate 8M -
      if [ $(( $(date +%s) - t )) -lt 5 ]; then   # failed at once: the Quest's video encoder is busy
        [ -z "$busy" ] && note "The Quest can't record: is Meta's own casting on? Stop it in the headset" && busy=1
        sleep 5
      else busy=; fi
    else
      [ -z "$said" ] && note "Waiting for the Quest: on, worn, and on the cable or the same Wi-Fi" && said=1
      sleep 3
    fi
  done
}
FIFO=$(mktemp -u)
trap 'kill $SPID 2>/dev/null; pkill -P $$ 2>/dev/null; rm -f "$FIFO"; exit 0' INT TERM
while :; do   # the window: if it's closed, it opens again (stop: the Desktop icon, or Ctrl-C)
  mkfifo "$FIFO"
  stream "$1" > "$FIFO" & SPID=$!
  ( sleep 3; osascript -e 'tell application "System Events" to if exists (process "ffplay") then set frontmost of process "ffplay" to true' >/dev/null 2>&1 ) &
  "$FFPLAY" -loglevel quiet -window_title "Quest" -fflags nobuffer -flags low_delay -framedrop \
    -probesize 32 -analyzeduration 0 -framerate 120 -sync ext -vf "crop=$CROP" -x 1280 -y 720 -i "$FIFO"
  # (the raw stream carries no timestamps: without -framerate/-sync ext ffplay plays it at 25 fps, so the
  # delay keeps growing; now each frame is shown as soon as it arrives)
  kill $SPID 2>/dev/null; pkill -P $SPID 2>/dev/null; pkill -f "[e]xec-out screenrecord"; rm -f "$FIFO"
  sleep 1
done
