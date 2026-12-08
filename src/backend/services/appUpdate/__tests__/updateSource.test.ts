import { FORK_SOURCE, UPSTREAM_SOURCE } from '../updateSource';

let mockArchitectures: string[] | null = ['arm64-v8a'];
jest.mock('expo-device', () => ({
  get supportedCpuArchitectures() {
    return mockArchitectures;
  },
}));

function setArchitectures(architectures: string[] | null) {
  mockArchitectures = architectures;
}

afterEach(() => {
  mockArchitectures = ['arm64-v8a'];
});

describe('upstream source', () => {
  test('accepts the numeric tags upstream publishes and rejects fork tags', () => {
    expect(UPSTREAM_SOURCE.tag.pattern.test('v0.7.0')).toBe(true);
    expect(UPSTREAM_SOURCE.tag.pattern.test('0.7.0')).toBe(true);
    expect(UPSTREAM_SOURCE.tag.pattern.test('v0.7.0-preset-messages.1')).toBe(false);
    expect(UPSTREAM_SOURCE.apkAssetName('v0.7.0')).toBe('cherry-studio-0.7.0-android.apk');
    expect(UPSTREAM_SOURCE.mirrorFallback).toBe(true);
  });

  test('orders by numeric release version', () => {
    expect(UPSTREAM_SOURCE.tag.compare('1.10.0', '1.9.0')).toBe(1);
    expect(UPSTREAM_SOURCE.tag.compare('1.9.0', '1.10.0')).toBe(-1);
    expect(UPSTREAM_SOURCE.tag.compare('1.9.0', '1.9.0')).toBe(0);
    expect(UPSTREAM_SOURCE.tag.compare('1.9', '1.9.0')).toBe(0);
  });
});

describe('fork source', () => {
  test('accepts fork release tags and rejects the bare upstream shape', () => {
    expect(FORK_SOURCE.tag.pattern.test('v0.7.0-preset-messages.1')).toBe(true);
    expect(FORK_SOURCE.tag.pattern.test('0.7.0-preset-messages.1')).toBe(true);
    expect(FORK_SOURCE.tag.pattern.test('v0.7.0')).toBe(false);
    expect(FORK_SOURCE.tag.pattern.test('v0.7.0-preset-messages')).toBe(false);
    expect(FORK_SOURCE.tag.version('v0.7.0-preset-messages.1')).toBe('0.7.0-preset-messages.1');
    expect(FORK_SOURCE.mirrorFallback).toBe(false);
  });

  test('orders revisions numerically rather than lexically', () => {
    const compare = FORK_SOURCE.tag.compare;
    expect(compare('0.7.0-preset-messages.2', '0.7.0-preset-messages.1')).toBe(1);
    expect(compare('0.7.0-preset-messages.10', '0.7.0-preset-messages.9')).toBe(1);
    expect(compare('0.7.0-preset-messages.1', '0.7.0-preset-messages.1')).toBe(0);
  });

  test('orders by the upstream base before the fork revision', () => {
    const compare = FORK_SOURCE.tag.compare;
    // A newer upstream base always wins, however large the older base's revision number is.
    expect(compare('0.8.0-preset-messages.1', '0.7.0-preset-messages.99')).toBe(1);
    expect(compare('0.7.0-preset-messages.99', '0.8.0-preset-messages.1')).toBe(-1);
    expect(compare('1.0.0-preset-messages.1', '0.9.9-preset-messages.1')).toBe(1);
  });

  test('orders a bare installed version below every fork release of the same base', () => {
    const compare = FORK_SOURCE.tag.compare;
    // Fork builds made before tags carried a suffix report the upstream version alone.
    expect(compare('0.7.0-preset-messages.1', '0.7.0')).toBe(1);
    expect(compare('0.7.0', '0.7.0-preset-messages.1')).toBe(-1);
    expect(compare('0.7.0', '0.7.0')).toBe(0);
    expect(compare('0.8.0-preset-messages.1', '0.7.0')).toBe(1);
    expect(compare('0.7.0-preset-messages.1', '0.8.0')).toBe(-1);
  });

  test('orders a release against the numeric revision an installed build reports', () => {
    const compare = FORK_SOURCE.tag.compare;
    // Expo's native generation only accepts digits and dots, so a build reports `0.7.0.2`.
    expect(compare('0.7.0-preset-messages.2', '0.7.0.2')).toBe(0);
    expect(compare('0.7.0-preset-messages.2', '0.7.0.1')).toBe(1);
    expect(compare('0.7.0-preset-messages.1', '0.7.0.2')).toBe(-1);
    expect(compare('0.8.0-preset-messages.1', '0.7.0.9')).toBe(1);
    expect(compare('0.7.0-preset-messages.9', '0.8.0.0')).toBe(-1);
  });

  test('refuses to order releases from different feature suffixes', () => {
    expect(() => FORK_SOURCE.tag.compare('0.7.0-other.1', '0.7.0-preset-messages.1')).toThrow(
      'different suffixes',
    );
  });

  test('accepts the versions an install reports and reduces them to an upstream base', () => {
    expect(UPSTREAM_SOURCE.tag.installed('0.7.0')).toBe('0.7.0');
    expect(() => UPSTREAM_SOURCE.tag.installed('0.7.0-preset-messages.1')).toThrow(
      'Invalid release version',
    );
    // Fork builds from before the version name carried a revision, and from after.
    expect(FORK_SOURCE.tag.installed('0.7.0')).toBe('0.7.0');
    expect(FORK_SOURCE.tag.installed('0.7.0.2')).toBe('0.7.0');
    expect(() => FORK_SOURCE.tag.installed('nightly')).toThrow('Invalid fork release version');
  });

  test('names the APK for the ABI this device installs', () => {
    setArchitectures(['arm64-v8a', 'armeabi-v7a']);
    expect(FORK_SOURCE.apkAssetName('v0.7.0-preset-messages.2')).toBe(
      'cherry-studio-0.7.0-preset-messages.2-android-arm64-v8a.apk',
    );
    // The list is ordered by preference: an x86_64 emulator that can also run ARM code must still
    // install the x86_64 build.
    setArchitectures(['x86_64', 'arm64-v8a']);
    expect(FORK_SOURCE.apkAssetName('v0.7.0-preset-messages.2')).toBe(
      'cherry-studio-0.7.0-preset-messages.2-android-x86_64.apk',
    );
    setArchitectures(['x86_64']);
    expect(FORK_SOURCE.apkAssetName('v0.7.0-preset-messages.2')).toBe(
      'cherry-studio-0.7.0-preset-messages.2-android-x86_64.apk',
    );
  });

  test('never names an asset for an unsupported device or a non-fork tag', () => {
    setArchitectures(['armeabi-v7a']);
    expect(() => FORK_SOURCE.apkAssetName('v0.7.0-preset-messages.2')).toThrow(
      'no supported CPU architecture',
    );
    expect(() => FORK_SOURCE.apkAssetName('v0.7.0')).toThrow('Invalid fork release tag');
  });

  test('reads a missing architecture list as unsupported instead of guessing', () => {
    setArchitectures(null);
    expect(() => FORK_SOURCE.apkAssetName('v0.7.0-preset-messages.1')).toThrow(
      'no supported CPU architecture',
    );
  });
});
