import type { AppUpdateChannel } from '@/shared/contracts/appUpdate';

export function resolveAppUpdateChannel(
  platform: string,
  nativeChannel: string | null,
  developmentApk: boolean,
  forkUpdates = false,
): AppUpdateChannel | null {
  if (platform === 'android') {
    // A fork build installs its own signed APK from its own repository, so its channel is the
    // app's own release line rather than an upstream distribution channel.
    if (forkUpdates) return 'apk';
    if (nativeChannel === 'production-apk' || (nativeChannel === null && developmentApk))
      return 'apk';
    if (nativeChannel === 'production-google-play') return 'google-play';
    if (nativeChannel === 'production-domestic-stores') return 'domestic-stores';
  }
  if (platform === 'ios' && nativeChannel === 'production-ios') return 'app-store';
  return null;
}
