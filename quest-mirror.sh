#!/bin/sh
# Shows what the Quest wearer sees, live in a window on this Mac (over USB): one eye, cropped to the middle of
# the lens. Needs adb (developer mode on the Quest) and scrcpy (brew install scrcpy, ~0.1 s delay); without
# scrcpy it falls back to adb screenrecord + ffplay (brew install ffmpeg), which lags more.
ADB=${ADB:-$(command -v adb || echo ~/Library/Android/sdk/platform-tools/adb)}
CROP=${CROP:-1730:974:1934:450}   # w:h:x:y of the right eye on the 3664×1920 display
export ADB                        # scrcpy finds adb through this
if ! "$ADB" get-state >/dev/null 2>&1; then
  echo "The Quest isn't connected: plug in the USB cable, put the headset on once (awake), allow USB debugging."
  exit 1
fi
if command -v scrcpy >/dev/null; then
  exec scrcpy --crop="$CROP" --no-audio --no-control --max-fps=60 --video-bit-rate=8M --window-title=Quest
fi
# Fallback. screenrecord stops after 3 minutes, so it restarts itself; close the window or Ctrl-C to stop.
trap 'exit 0' INT
while :; do
  t0=$(date +%s)
  "$ADB" exec-out screenrecord --output-format=h264 --bit-rate 12M - |
    ffplay -loglevel error -window_title "Quest" -fflags nobuffer -flags low_delay -framedrop -autoexit \
      -probesize 32 -analyzeduration 0 -framerate 120 -sync ext \
      -vf "crop=$CROP" -x 1280 -y 720 -
  # (the raw stream carries no timestamps: without -framerate/-sync ext ffplay plays it at 25 fps, so the
  # delay keeps growing; now each frame is shown as soon as it arrives)
  [ $(( $(date +%s) - t0 )) -lt 170 ] && exit 0   # closed before the 3 minutes were up: done
done
