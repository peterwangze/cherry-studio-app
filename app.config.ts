import 'tsx/cjs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

import reportingServices from './src/frontend/appShell/observability/reportingServices.json';
import { APP_LANGUAGES } from './src/shared/utils/languages';

export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = process.env.PROFILE ?? 'production';
  if (!['development', 'preview', 'production'].includes(profile)) {
    throw new Error(`Unknown PROFILE: ${profile}. Expected development, preview, or production.`);
  }
  const apkUpdatesSetting = process.env.APK_UPDATES_ENABLED ?? 'false';
  if (!['true', 'false'].includes(apkUpdatesSetting)) {
    throw new Error(`Invalid APK_UPDATES_ENABLED: ${apkUpdatesSetting}. Expected true or false.`);
  }
  const domesticStoresSetting = process.env.DOMESTIC_STORES_ENABLED ?? 'false';
  if (!['true', 'false'].includes(domesticStoresSetting)) {
    throw new Error(
      `Invalid DOMESTIC_STORES_ENABLED: ${domesticStoresSetting}. Expected true or false.`,
    );
  }
  // A fork publishes its own signed releases, so it declares both the source and the enablement.
  const forkUpdateSetting = process.env.FORK_UPDATE_SOURCE ?? 'false';
  if (!['true', 'false'].includes(forkUpdateSetting)) {
    throw new Error(`Invalid FORK_UPDATE_SOURCE: ${forkUpdateSetting}. Expected true or false.`);
  }
  const forkUpdates = forkUpdateSetting === 'true';
  // A fork release must report which revision it was published as, otherwise the updater cannot
  // tell a current install from an outdated one. Expo's native generation only accepts a version
  // name made of digits and dots, so a fork release reports its base version plus the revision as
  // a fourth component: tag `v0.7.0-preset-messages.2` is built with `APP_VERSION=0.7.0.2`.
  const appVersion = process.env.APP_VERSION ?? config.version;
  if (appVersion && !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(appVersion)) {
    throw new Error(
      `Invalid APP_VERSION: ${appVersion}. Expected a numeric version such as 0.7.0 or 0.7.0.2.`,
    );
  }

  const suffix = profile === 'development' ? '.dev' : profile === 'preview' ? '.preview' : '';
  const bundleIdentifier = `${config.ios!.bundleIdentifier}${suffix}`;
  const groupIdentifier = `group.${bundleIdentifier}`;
  const widgetBundleIdentifier = `${bundleIdentifier}.ExpoWidgetsTarget`;
  const eas = config.extra?.eas;
  const reporting = {
    environment: profile,
    services: Object.fromEntries(
      Object.entries(reportingServices).map(([name, service]) => [
        name,
        profile === 'production' &&
          process.env.EXPO_PUBLIC_STORYBOOK_ENABLED !== 'true' &&
          service.enabled,
      ]),
    ),
  };

  return {
    ...config,
    name:
      profile === 'development'
        ? `${config.name} Dev`
        : profile === 'preview'
          ? `${config.name} Preview`
          : config.name!,
    slug: config.slug!,
    version: appVersion,
    scheme: `cherrystudio${suffix.replace('.', '-')}`,
    updates: {
      ...config.updates,
      enabled: profile !== 'development' && process.env.EXPO_PUBLIC_STORYBOOK_ENABLED !== 'true',
    },
    ios: {
      ...config.ios,
      buildNumber: process.env.EAS_BUILD_IOS_BUILD_NUMBER ?? config.ios?.buildNumber,
      bundleIdentifier,
      infoPlist: {
        ...config.ios?.infoPlist,
        BGTaskSchedulerPermittedIdentifiers: [
          ...(config.ios?.infoPlist?.BGTaskSchedulerPermittedIdentifiers ?? []),
          `${bundleIdentifier}.continued-processing.*`,
        ],
      },
      entitlements: {
        ...config.ios?.entitlements,
        'com.apple.security.application-groups': [
          groupIdentifier,
          `group.${bundleIdentifier}.system-integration`,
        ],
      },
    },
    android: {
      ...config.android,
      // Fork releases are installed over each other by the in-app updater, which requires the new
      // package to carry a strictly higher versionCode. EAS assigns it for cloud builds; a local
      // release build passes one explicitly.
      versionCode: process.env.ANDROID_VERSION_CODE
        ? Number(process.env.ANDROID_VERSION_CODE)
        : config.android?.versionCode,
      package: `${config.android!.package}${suffix}`,
    },
    plugins: [
      [
        './scripts/withAppUpdates.js',
        {
          // Profile env is shared by build submission, native generation and OTA fingerprints.
          domesticStoresEnabled: domesticStoresSetting === 'true',
          // A fork preview build installs its own signed APK; leaving the flag off keeps the
          // upstream preview profile unchanged.
          apkUpdatesEnabled:
            (forkUpdates || profile !== 'preview') &&
            apkUpdatesSetting === 'true' &&
            !['production-google-play', 'production-domestic-stores'].includes(
              process.env.EAS_BUILD_PROFILE ?? '',
            ),
          forkUpdateSource: forkUpdates,
        },
      ] as [
        string,
        { apkUpdatesEnabled: boolean; domesticStoresEnabled: boolean; forkUpdateSource: boolean },
      ],
      ...(profile === 'production' ? ['./scripts/withAndroidReleaseOptimization.js'] : []),
      ...(config.plugins ?? []),
      '@preeternal/react-native-file-hash',
      '@siteed/sherpa-onnx.rn',
      './plugins/withDiagnostics',
      './plugins/withCloudSigning',
      ...(profile !== 'development' ? ['./plugins/withAndroidBaselineProfile'] : []),
      './modules/crash-reporting/app.plugin.js',
      './scripts/withReportingAutolinking.js',
    ]
      .filter((plugin) => {
        const name = Array.isArray(plugin) ? plugin[0] : plugin;
        return name !== '@sentry/react-native/expo' || reporting.services.sentry;
      })
      .map((plugin) => {
        if (plugin === 'expo-dev-client') {
          return [plugin, { addGeneratedScheme: profile === 'development' }];
        }
        if (plugin === 'expo-localization') {
          return [
            plugin,
            {
              supportedLocales: {
                // iOS resolves some system prompts, such as location, through this list, so it
                // must name the `.lproj` directories generated from `locales`.
                ios: Object.keys(config.locales!),
                android: APP_LANGUAGES.map(({ value }) => value),
              },
            },
          ];
        }
        if (Array.isArray(plugin) && plugin[0] === 'expo-build-properties') {
          return [
            plugin[0],
            {
              ...plugin[1],
              android: {
                ...plugin[1].android,
                enableMinifyInReleaseBuilds: profile === 'production',
                enableShrinkResourcesInReleaseBuilds: profile === 'production',
                // Compressed native libraries only help direct APK downloads; the Google Play profile opts out.
                useLegacyPackaging:
                  profile !== 'development' && process.env.ANDROID_COMPRESS_NATIVE_LIBS !== 'false',
              },
            },
          ];
        }
        if (Array.isArray(plugin) && plugin[0] === 'expo-widgets') {
          return [
            plugin[0],
            { ...plugin[1], bundleIdentifier: widgetBundleIdentifier, groupIdentifier },
          ];
        }
        return plugin;
      }),
    extra: {
      ...config.extra,
      configServiceOrigin: process.env.CONFIG_SERVICE_ORIGIN,
      // Packaged builds gate on the native `production-apk` channel; only development reads the flag.
      // Native APK installation capability is separately embedded by withAppUpdates.
      isApkUpdatesEnabled: profile === 'development' && apkUpdatesSetting === 'true',
      // The update service reads this to select the release source and compare fork versions.
      appUpdateSource: forkUpdates ? 'fork' : 'upstream',
      sentryEnvironment: profile,
      reporting,
      eas: {
        ...eas,
        build: {
          ...eas?.build,
          experimental: {
            ...eas?.build?.experimental,
            ios: {
              ...eas?.build?.experimental?.ios,
              appExtensions: [
                {
                  targetName: 'ExpoWidgetsTarget',
                  bundleIdentifier: widgetBundleIdentifier,
                  entitlements: { 'com.apple.security.application-groups': [groupIdentifier] },
                },
                {
                  targetName: 'CherryShareExtension',
                  bundleIdentifier: `${bundleIdentifier}.CherryShareExtension`,
                  entitlements: {
                    'com.apple.security.application-groups': [
                      `group.${bundleIdentifier}.system-integration`,
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    },
  };
};
