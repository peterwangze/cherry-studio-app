import { resolveAppUpdateChannel } from '../appUpdateChannel';

test.each([
  ['production-apk', false, 'apk'],
  ['production-google-play', false, 'google-play'],
  ['production-domestic-stores', false, 'domestic-stores'],
  ['preview', false, null],
  [null, false, null],
] as const)('maps upstream channel %s to %s', (nativeChannel, fork, expected) => {
  expect(resolveAppUpdateChannel('android', nativeChannel, false, fork)).toBe(expected);
});

test('a fork build installs its own releases regardless of the embedded upstream channel', () => {
  // The fork reuses the preview profile, whose channel is `preview`; the flag is what enables it.
  expect(resolveAppUpdateChannel('android', 'preview', false, true)).toBe('apk');
  expect(resolveAppUpdateChannel('android', null, false, true)).toBe('apk');
});

test('the fork flag never enables updates on another platform', () => {
  expect(resolveAppUpdateChannel('ios', 'production-ios', false, true)).toBe('app-store');
  expect(resolveAppUpdateChannel('ios', 'preview', false, true)).toBeNull();
  expect(resolveAppUpdateChannel('web', null, false, true)).toBeNull();
});

test('a development client keeps its explicit opt-in and never overrides a native channel', () => {
  expect(resolveAppUpdateChannel('android', null, true)).toBe('apk');
  expect(resolveAppUpdateChannel('android', 'production-google-play', true)).toBe('google-play');
  expect(resolveAppUpdateChannel('android', null, false)).toBeNull();
});
