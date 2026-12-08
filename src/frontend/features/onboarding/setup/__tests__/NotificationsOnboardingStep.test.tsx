import type { PropsWithChildren, ReactNode } from 'react';
import { Platform } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { PreferenceProvider } from '@/frontend/data/PreferenceProvider';
import type { BackgroundRunSettings } from '@/shared/contracts/backgroundExecution';

import { NotificationsOnboardingStep } from '../NotificationsOnboardingStep';
import type { OnboardingProgress } from '../useOnboardingProgress';
import { createPreferenceClient } from './_onboardingTestUtils';

const mockExecution = {
  openSettings: jest.fn(),
  requestBatteryOptimizationExemption: jest.fn(),
  openVendorSettings: jest.fn(),
};
/** `undefined` is a settings read that has not returned yet. */
let mockSettings: BackgroundRunSettings | null | undefined;
// Progress saving and failure reporting belong to the onboarding actions; only the wiring is under test.
const mockAct = jest.fn(async (work: () => Promise<unknown>) => {
  await work().catch(() => {});
});

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/frontend/data', () => ({
  useBackendModule: (key: string) => (key === 'backgroundExecution' ? mockExecution : {}),
  usePreference: jest.requireActual('@/frontend/data/hooks/usePreference').usePreference,
}));
jest.mock('@/frontend/data/hooks', () => ({
  usePreference: jest.requireActual('@/frontend/data/hooks/usePreference').usePreference,
  useNotificationSystemSettings: () => ({ settings: { data: mockSettings } }),
}));
jest.mock('../useNotificationOnboardingActions', () => ({
  useNotificationOnboardingActions: () => ({
    act: mockAct,
    continue: jest.fn(),
    skip: jest.fn(),
    isActing: false,
  }),
}));
jest.mock('../../components/OnboardingPage', () => ({
  OnboardingButton: 'OnboardingButton',
  OnboardingChoice: 'OnboardingChoice',
  OnboardingPage: ({ children, footer }: PropsWithChildren<{ footer?: ReactNode }>) => (
    <>
      {children}
      {footer}
    </>
  ),
}));

let renderer: ReactTestRenderer;
const progress = {
  advance: jest.fn(),
  isSaving: false,
  saveFailed: false,
} as unknown as OnboardingProgress;

function render() {
  act(() => {
    renderer = create(
      <PreferenceProvider preference={createPreferenceClient()}>
        <NotificationsOnboardingStep progress={progress} />
      </PreferenceProvider>,
    );
  });
}

function button(testID: string): ReactTestInstance {
  return renderer.root.findByProps({ testID });
}

function pageText(): string {
  return renderer.root
    .findAllByType('Text' as never)
    .map((text) =>
      Array.isArray(text.props.children)
        ? text.props.children.join('')
        : String(text.props.children ?? ''),
    )
    .join('\n');
}

const backgroundSettings = (batteryOptimizationExempt: boolean | null): BackgroundRunSettings => ({
  batteryOptimizationExempt,
  liveActivitiesEnabled: null,
  lowPowerMode: false,
  manufacturer: 'Google',
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings = undefined;
  mockExecution.openSettings.mockResolvedValue(undefined);
  mockExecution.requestBatteryOptimizationExemption.mockResolvedValue(undefined);
  mockExecution.openVendorSettings.mockResolvedValue(undefined);
  jest.replaceProperty(Platform, 'OS', 'android');
});

afterEach(() => {
  act(() => renderer.unmount());
  jest.restoreAllMocks();
});

describe('Android background running setup', () => {
  test('offers the direct exemption request while the battery still optimizes the app', async () => {
    mockSettings = backgroundSettings(false);
    render();
    const battery = button('onboarding-background-battery');
    expect(pageText()).toContain('backgroundRun.android.battery: backgroundRun.android.restricted');
    expect(battery.props.children).toBe('backgroundRun.android.requestBatteryExemption');

    await act(async () => battery.props.onPress());

    expect(mockExecution.requestBatteryOptimizationExemption).toHaveBeenCalledTimes(1);
    expect(mockExecution.openSettings).not.toHaveBeenCalled();
  });

  test('sends an already exempt device to the optimization list for review', async () => {
    mockSettings = backgroundSettings(true);
    render();
    const battery = button('onboarding-background-battery');
    expect(pageText()).toContain(
      'backgroundRun.android.battery: backgroundRun.android.unrestricted',
    );
    expect(battery.props.children).toBe('backgroundRun.android.battery');

    await act(async () => battery.props.onPress());

    expect(mockExecution.openSettings).toHaveBeenCalledTimes(1);
    expect(mockExecution.requestBatteryOptimizationExemption).not.toHaveBeenCalled();
  });

  test('opens the list instead of a direct request while the system state is unknown', async () => {
    render();
    const battery = button('onboarding-background-battery');
    expect(pageText()).not.toContain('backgroundRun.android.restricted');
    expect(battery.props.children).toBe('backgroundRun.android.battery');

    await act(async () => battery.props.onPress());

    expect(mockExecution.openSettings).toHaveBeenCalledTimes(1);
    expect(mockExecution.requestBatteryOptimizationExemption).not.toHaveBeenCalled();
  });

  test('opens the manufacturer background page from its own button', async () => {
    mockSettings = backgroundSettings(false);
    render();
    const vendor = button('onboarding-background-vendor');
    expect(vendor.props.children).toBe('backgroundRun.android.vendor');

    await act(async () => vendor.props.onPress());

    expect(mockExecution.openVendorSettings).toHaveBeenCalledTimes(1);
  });
});

test('other platforms keep the single background settings button', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  render();
  expect(renderer.root.findAllByProps({ testID: 'onboarding-background-battery' })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'onboarding-background-vendor' })).toHaveLength(0);
  expect(pageText()).toContain('backgroundRun.ios.guide');
});
