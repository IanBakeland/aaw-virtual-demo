#!/bin/sh
# Builds the Quest app (Data Web VR) with Meta's Bubblewrap: app-release-signed.apk in this folder.
# Install on the Quest (USB, developer mode): adb install -r app-release-signed.apk → Library → Unknown Sources.
# The app opens https://ianbakeland.com/aaw-virtual-demo/ (publish changes there: git push origin HEAD:main);
# rebuild when the URL, name, icon or version changes (bump appVersionCode in twa-manifest.json).
set -e
cd "$(dirname "$0")"
. ./keystore.env   # signing key passwords (local only, see .gitignore)
yes n | bubblewrap update --skipVersionUpgrade   # the project from twa-manifest.json (its URL, version)
sed -i '' 's/jcenter()/mavenCentral()/' build.gradle   # Meta's docs: jcenter is gone
bubblewrap build --skipPwaValidation
