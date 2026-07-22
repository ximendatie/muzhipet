const path = require('path');
const { signAsync } = require('@electron/osx-sign');

module.exports = async function adhocSign(context) {
  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);

  await signAsync({
    app: appPath,
    platform: 'darwin',
    identity: '-',
    identityValidation: false,
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    optionsForFile: () => ({
      hardenedRuntime: false,
      signatureFlags: [],
    }),
  });

  console.log(`  • applied ad-hoc signature  app=${appPath}`);
};
