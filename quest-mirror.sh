#!/bin/sh
# Shows what the Quest wearer sees, live in a window on this Mac: one eye, cropped to the middle of the lens.
#   ./quest-mirror.sh        over USB (lowest delay)
#   ./quest-mirror.sh wifi   over Wi-Fi: with the cable in, it switches the Quest to Wi-Fi debugging and remembers
#                            its address, so you can unplug; later runs connect without the cable (until the Quest
#                            restarts or changes network: then plug in once more)
# Needs adb (developer mode on the Quest) and ffplay (brew install ffmpeg). (scrcpy 5 can't capture the Quest 2:
# its OS rejects scrcpy's screen capture, "Wrong number of arguments"; adb screenrecord works.)
ADB=${ADB:-$(command -v adb || echo ~/Library/Android/sdk/platform-tools/adb)}
CROP=${CROP:-1730:974:1934:450}   # w:h:x:y of the right eye on the 3664×1920 display
S=-d                              # which Quest: the one on the cable, or (wifi) its address

if [ "$1" = wifi ]; then
  IPF="$HOME/.quest-ip"           # the Quest's last Wi-Fi address
  IP=$(cat "$IPF" 2>/dev/null)
  state() { [ -n "$IP" ] && "$ADB" connect "$IP:5555" >/dev/null 2>&1; "$ADB" -s "$IP:5555" get-state 2>&1; }
  # not reachable yet but on the cable: switch it to Wi-Fi (this restarts its debugging) and remember where it is
  if ! state | grep -q '^device' && "$ADB" -d get-state >/dev/null 2>&1; then
    IP=$("$ADB" -d shell ip -f inet addr show wlan0 | awk '/inet /{sub(/\/.*/, "", $2); print $2}')
    echo "$IP" > "$IPF"
    "$ADB" -d tcpip 5555 >/dev/null
    for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; state | grep -q '^device' && break; done
    echo "Wi-Fi debugging on ($IP): you can unplug the cable now."
  fi
  case "$(state)" in
    device*) ;;
    *unauthorized*) echo "The Quest asks to allow debugging from this Mac: put the headset on, tick 'always allow', OK; then run this again."; exit 1 ;;
    *) echo "Can't reach the Quest over Wi-Fi${IP:+ at $IP}: plug in the cable once and run this again (same Wi-Fi as the Mac)."; exit 1 ;;
  esac
  S="-s $IP:5555"
elif ! "$ADB" -d get-state >/dev/null 2>&1; then
  echo "The Quest isn't connected: plug in the USB cable, put the headset on once (awake), allow USB debugging."
  echo "(Or over Wi-Fi: ./quest-mirror.sh wifi)"
  exit 1
fi
# screenrecord stops after 3 minutes, so it restarts itself; close the window or Ctrl-C to stop.
# A headset nobody wears sleeps and sends no picture: then it waits until someone puts it on.
awake() { "$ADB" $S shell dumpsys power 2>/dev/null | grep -q 'mWakefulness=Awake'; }
trap 'exit 0' INT
while :; do
  if ! awake; then
    echo "Waiting for the headset to wake up (put it on)..."
    until awake; do sleep 2; done
  fi
  t0=$(date +%s)
  "$ADB" $S exec-out screenrecord --output-format=h264 --bit-rate 8M - |
    ffplay -loglevel error -window_title "Quest" -fflags nobuffer -flags low_delay -framedrop -autoexit \
      -probesize 32 -analyzeduration 0 -framerate 120 -sync ext \
      -vf "crop=$CROP" -x 1280 -y 720 -
  # (the raw stream carries no timestamps: without -framerate/-sync ext ffplay plays it at 25 fps, so the
  # delay keeps growing; now each frame is shown as soon as it arrives)
  # closed before the 3 minutes were up while the headset is awake: done (it fell asleep: wait for it again)
  [ $(( $(date +%s) - t0 )) -lt 170 ] && awake && exit 0
done
