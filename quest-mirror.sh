#!/bin/sh
# Shows what the Quest wearer sees, live in a window on this Mac (over USB, no app needed): one eye,
# cropped to the middle of the lens. Needs adb (developer mode on the Quest) and ffplay (brew install ffmpeg).
# screenrecord stops after 3 minutes, so it restarts itself; close the window or Ctrl-C to stop.
ADB=${ADB:-$(command -v adb || echo ~/Library/Android/sdk/platform-tools/adb)}
CROP=${CROP:-1730:974:1934:450}   # w:h:x:y of the right eye on the 3664×1920 display
trap 'exit 0' INT
while :; do
  t0=$(date +%s)
  "$ADB" exec-out screenrecord --output-format=h264 --bit-rate 12M - |
    ffplay -loglevel error -window_title "Quest" -fflags nobuffer -flags low_delay -framedrop -autoexit \
      -vf "crop=$CROP" -x 1280 -y 720 -
  [ $(( $(date +%s) - t0 )) -lt 170 ] && exit 0   # closed before the 3 minutes were up: done
done
