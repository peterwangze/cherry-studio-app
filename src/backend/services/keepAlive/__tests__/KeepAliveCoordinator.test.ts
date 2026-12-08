import { Linking, Platform } from 'react-native';

import { KeepAliveCoordinator, type KeepAliveSource } from '../KeepAliveCoordinator';

type OnInterrupt = (reason: Error) => void | Promise<void>;

let mockNative: Record<string, jest.Mock> | null = null;
jest.mock('../../../../../modules/system-integration', () => ({
  getSystemIntegration: () => mockNative,
}));

function createSource() {
  const release = jest.fn();
  const acquire = jest.fn((_tag: string, _onInterrupt?: OnInterrupt) => ({ release }));
  return { acquire, release, source: { acquire } satisfies KeepAliveSource };
}

describe('KeepAliveCoordinator', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('hands iOS leases to the finite background source and Android leases to the foreground service', async () => {
    for (const [platform, selected] of [
      ['ios', 'ios'],
      ['android', 'android'],
    ] as const) {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
      const ios = createSource();
      const android = createSource();
      const coordinator = new KeepAliveCoordinator(ios.source, android.source);
      await coordinator._doInit();
      const onInterrupt = jest.fn();

      const lease = coordinator.acquire('job.painting.generate', onInterrupt);
      lease.release();

      const chosen = selected === 'ios' ? ios : android;
      const other = selected === 'ios' ? android : ios;
      expect(chosen.acquire).toHaveBeenCalledWith('job.painting.generate', onInterrupt);
      expect(chosen.release).toHaveBeenCalledTimes(1);
      expect(other.acquire).not.toHaveBeenCalled();
      await coordinator._doStop();
    }
  });

  test('no-ops on platforms without a mechanism', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const ios = createSource();
    const android = createSource();
    const coordinator = new KeepAliveCoordinator(ios.source, android.source);
    await coordinator._doInit();

    coordinator.acquire('chat').release();

    expect(ios.acquire).not.toHaveBeenCalled();
    expect(android.acquire).not.toHaveBeenCalled();
    await coordinator._doStop();
  });

  test('no-ops after stop so a late consumer cannot reach a stopped source', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const ios = createSource();
    const android = createSource();
    const coordinator = new KeepAliveCoordinator(ios.source, android.source);
    await coordinator._doInit();
    await coordinator._doStop();

    coordinator.acquire('late').release();

    expect(ios.acquire).not.toHaveBeenCalled();
  });

  test('hands the battery exemption request and the vendor page to the native module', async () => {
    mockNative = {
      openBackgroundRunSettings: jest.fn(),
      requestBatteryOptimizationExemption: jest.fn(),
      openVendorBackgroundSettings: jest.fn(),
    };
    const coordinator = new KeepAliveCoordinator(createSource().source, createSource().source);
    await coordinator._doInit();

    await coordinator.requestBatteryOptimizationExemption();
    await coordinator.openVendorSettings();

    expect(mockNative.requestBatteryOptimizationExemption).toHaveBeenCalledTimes(1);
    expect(mockNative.openVendorBackgroundSettings).toHaveBeenCalledTimes(1);
    expect(mockNative.openBackgroundRunSettings).not.toHaveBeenCalled();
  });

  test('a missing direct request falls back to the battery optimization list', async () => {
    mockNative = { openBackgroundRunSettings: jest.fn() };
    const coordinator = new KeepAliveCoordinator(createSource().source, createSource().source);
    await coordinator._doInit();

    await coordinator.requestBatteryOptimizationExemption();

    expect(mockNative.openBackgroundRunSettings).toHaveBeenCalledTimes(1);
  });

  test('a native boundary without these methods falls back to system settings', async () => {
    mockNative = null;
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const coordinator = new KeepAliveCoordinator(createSource().source, createSource().source);
    await coordinator._doInit();

    await coordinator.requestBatteryOptimizationExemption();
    await coordinator.openVendorSettings();

    expect(open).toHaveBeenCalledTimes(2);
  });
});
