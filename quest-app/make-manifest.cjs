// Writes twa-manifest.json (Bubblewrap's app config) from the published web manifest: run once, from quest-app/
const core = require(require('child_process').execSync('npm root -g').toString().trim()
  + '/@meta-quest/bubblewrap-cli/node_modules/@meta-quest/bubblewrap-core');
(async () => {
  const m = await core.TwaManifest.fromWebManifest('https://ianbakeland.com/aaw-virtual-demo/manifest.webmanifest');
  Object.assign(m, {
    packageId: 'com.ianbakeland.datawebvr', isMetaQuest: true, horizonOSAppMode: 'immersive',
    signingKey: { path: './android.keystore', alias: 'android' }, appVersionCode: 1, appVersionName: '1.0.0',
  });
  await m.saveToFile('./twa-manifest.json');
  console.log(JSON.stringify({ name: m.name, host: m.host, launchUrl: m.startUrl, mode: m.horizonOSAppMode, icon: m.iconUrl }));
})().catch(e => { console.error(e); process.exit(1); });
