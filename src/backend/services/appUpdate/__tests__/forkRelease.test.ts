import type { ApkUpdateRelease } from '@/shared/contracts/appUpdate';

import { assertApkRelease } from '../apkRelease';
import { FORK_SOURCE } from '../updateSource';

let mockArchitectures: string[] = ['x86_64'];
jest.mock('expo-device', () => ({
  get supportedCpuArchitectures() {
    return mockArchitectures;
  },
}));

const version = '0.7.0-preset-messages.2';
const base = `https://github.com/peterwangze/cherry-studio-app/releases/download/v${version}`;
const forkRelease: ApkUpdateRelease = {
  channel: 'apk',
  id: `apk:${version}`,
  currentVersion: '0.7.0-preset-messages.1',
  latestVersion: version,
  notes: null,
  downloadUrl: `${base}/cherry-studio-${version}-android-x86_64.apk`,
  checksumUrl: `${base}/SHA256SUMS`,
};

beforeEach(() => {
  mockArchitectures = ['x86_64'];
});

test('accepts a fork release that matches the source and this device', () => {
  expect(() => assertApkRelease(forkRelease, '0.7.0-preset-messages.1', FORK_SOURCE)).not.toThrow();
});

test.each([
  { downloadUrl: forkRelease.downloadUrl.replace('peterwangze', 'CherryHQ') },
  { downloadUrl: forkRelease.downloadUrl.replace('https:', 'http:') },
  { downloadUrl: forkRelease.downloadUrl.replace('-x86_64.apk', '-arm64-v8a.apk') },
  { downloadUrl: `${forkRelease.downloadUrl}?redirect=evil` },
  { checksumUrl: forkRelease.checksumUrl.replace(`v${version}`, 'v0.7.0-preset-messages.1') },
  { latestVersion: '0.7.0-preset-messages.3' },
  { id: 'apk:0.7.0-preset-messages.3' },
])('rejects a fork release whose URLs or identity do not match: %j', (overrides) => {
  expect(() =>
    assertApkRelease({ ...forkRelease, ...overrides }, '0.7.0-preset-messages.1', FORK_SOURCE),
  ).toThrow();
});

test('rejects a fork release that is not newer than the installed one', () => {
  expect(() => assertApkRelease(forkRelease, version, FORK_SOURCE)).toThrow();
});

test('rejects a fork release on a device whose APK it does not publish', () => {
  mockArchitectures = ['arm64-v8a'];
  expect(() => assertApkRelease(forkRelease, '0.7.0-preset-messages.1', FORK_SOURCE)).toThrow();
});
