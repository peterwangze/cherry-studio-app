import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { PreferenceProvider } from '@/frontend/data/PreferenceProvider';
import type { BackgroundRunSettings } from '@/shared/contracts/backgroundExecution';
import type { PreferenceClient, PreferenceKeyType } from '@/shared/data/preference';

import NotificationSettingsScreen from '../NotificationSettingsScreen';

const preferenceKey = 'app.ios_continued_processing.enabled';
const titleKey = 'settings.notifications.continuedProcessing.title';
const settingsFailedToast = {
  label: 'settings.notifications.completion.settingsFailed',
  variant: 'danger',
};
const originalVersion = Object.getOwnPropertyDescriptor(Platform, 'Version')!;
const mockShowToast = jest.fn();
const mockExecution = {
  openSettings: jest.fn(),
  requestBatteryOptimizationExemption: jest.fn(),
  openVendorSettings: jest.fn(),
};
/** `undefined` is a settings read that has not returned yet. */
let mockSettings: BackgroundRunSettings | null | undefined;

jest.mock('@cherrystudio/ui/components', () => ({
  Section: Object.assign(({ children }: PropsWithChildren) => children, {
    Item: 'SectionItem',
    SwitchItem: 'SwitchItem',
  }),
  useToast: () => ({ toast: { show: mockShowToast } }),
}));
jest.mock('../../components/SettingsScrollPage', () => ({
  SettingsScrollPage: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@/frontend/data', () => ({
  useBackendModule: () => mockExecution,
}));
jest.mock('@/frontend/data/hooks', () => ({
  usePreference: jest.requireActual('@/frontend/data/hooks/usePreference').usePreference,
  useBackgroundExecutionStatus: () => 'idle',
  useNotificationSystemSettings: () => ({
    settings: { data: mockSettings, isError: false },
  }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let renderer: ReactTestRenderer;
let saved: boolean | undefined;
const listeners = new Set<() => void>();
const setPreference = jest.fn<Promise<void>, Parameters<PreferenceClient['set']>>();
const preference: PreferenceClient = {
  getCachedValue: ((key: PreferenceKeyType) =>
    key === preferenceKey ? saved : undefined) as PreferenceClient['getCachedValue'],
  getMultipleCached: jest.fn(),
  set: setPreference,
  setMultiple: jest.fn(),
  subscribeChange: (key) => (listener) => {
    if (key !== preferenceKey) return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

function render(os: typeof Platform.OS, version: string | number) {
  jest.replaceProperty(Platform, 'OS', os);
  Object.defineProperty(Platform, 'Version', { configurable: true, value: version });
  act(() => {
    renderer = create(
      <PreferenceProvider preference={preference}>
        <NotificationSettingsScreen />
      </PreferenceProvider>,
    );
  });
}

function continuedProcessingSwitches() {
  return renderer.root
    .findAllByType('SwitchItem' as never)
    .filter((row) => row.props.label === titleKey);
}

function checklistRow(testID: string) {
  return renderer.root.findByProps({ testID });
}

const backgroundSettings = (batteryOptimizationExempt: boolean | null): BackgroundRunSettings => ({
  batteryOptimizationExempt,
  liveActivitiesEnabled: null,
  lowPowerMode: false,
  manufacturer: 'Google',
});

beforeEach(() => {
  saved = undefined;
  mockSettings = undefined;
  jest.clearAllMocks();
  mockExecution.openSettings.mockResolvedValue(undefined);
  mockExecution.requestBatteryOptimizationExemption.mockResolvedValue(undefined);
  mockExecution.openVendorSettings.mockResolvedValue(undefined);
  setPreference.mockImplementation(async (key, value) => {
    if (key !== preferenceKey) return;
    saved = value as boolean;
    for (const listener of listeners) listener();
  });
});

afterEach(() => {
  act(() => renderer.unmount());
  jest.restoreAllMocks();
  Object.defineProperty(Platform, 'Version', originalVersion);
});

test.each([
  ['ios', '18.7'],
  ['android', 36],
  ['web', 26],
] as const)('hides the switch on %s %s', (os, version) => {
  render(os, version);
  expect(continuedProcessingSwitches()).toHaveLength(0);
  expect(listeners.size).toBe(0);
});

test.each(['26.0', '27.1'])('shows the switch and persists changes on iOS %s', async (version) => {
  render('ios', version);
  expect(continuedProcessingSwitches()).toHaveLength(1);
  const row = continuedProcessingSwitches()[0]!;
  expect(row.props.value).toBe(true);
  expect(row.props.accessibilityLabel).toBe(titleKey);
  expect(row.props.accessibilityHint).toBe(
    'settings.notifications.continuedProcessing.description',
  );

  await act(async () => row.props.onValueChange(false));
  expect(setPreference).toHaveBeenLastCalledWith(preferenceKey, false, { optimistic: false });
  expect(row.props.value).toBe(false);

  await act(async () => row.props.onValueChange(true));
  expect(setPreference).toHaveBeenLastCalledWith(preferenceKey, true, { optimistic: false });
  expect(row.props.value).toBe(true);
});

test('leaves the committed value visible and reports a failed write', async () => {
  saved = true;
  render('ios', '26.0');
  const row = continuedProcessingSwitches()[0]!;
  const write = Promise.withResolvers<void>();
  setPreference.mockReturnValueOnce(write.promise);

  act(() => row.props.onValueChange(false));
  expect(setPreference).toHaveBeenLastCalledWith(preferenceKey, false, { optimistic: false });
  expect(row.props.value).toBe(true);
  expect(mockShowToast).not.toHaveBeenCalled();

  await act(async () => write.reject(new Error('Write failed')));
  expect(saved).toBe(true);
  expect(row.props.value).toBe(true);
  expect(mockShowToast).toHaveBeenCalledWith({
    label: 'backgroundRun.ios.saveFailed',
    variant: 'danger',
  });
});

describe('Android background running checklist', () => {
  test('asks for the exemption directly while the battery still optimizes the app', async () => {
    mockSettings = backgroundSettings(false);
    render('android', 36);
    const row = checklistRow('settings-background-battery');
    expect(row.props.description).toBe('backgroundRun.android.restricted');

    await act(async () => row.props.onPress());

    expect(mockExecution.requestBatteryOptimizationExemption).toHaveBeenCalledTimes(1);
    expect(mockExecution.openSettings).not.toHaveBeenCalled();
  });

  test('opens the optimization list for review once the exemption is allowed', async () => {
    mockSettings = backgroundSettings(true);
    render('android', 36);
    const row = checklistRow('settings-background-battery');
    expect(row.props.description).toBe('backgroundRun.android.unrestricted');

    await act(async () => row.props.onPress());

    expect(mockExecution.openSettings).toHaveBeenCalledTimes(1);
    expect(mockExecution.requestBatteryOptimizationExemption).not.toHaveBeenCalled();
  });

  test('opens the list instead of a direct request while the system state is unknown', async () => {
    render('android', 36);
    const row = checklistRow('settings-background-battery');
    expect(row.props.description).toBe('backgroundRun.unknown');

    await act(async () => row.props.onPress());

    expect(mockExecution.openSettings).toHaveBeenCalledTimes(1);
    expect(mockExecution.requestBatteryOptimizationExemption).not.toHaveBeenCalled();
  });

  test('opens the manufacturer background page from the vendor row', async () => {
    mockSettings = backgroundSettings(false);
    render('android', 36);
    const row = checklistRow('settings-background-vendor');
    expect(row.props.description).toBe('backgroundRun.android.vendorHint');

    await act(async () => row.props.onPress());

    expect(mockExecution.openVendorSettings).toHaveBeenCalledTimes(1);
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  test('reports a system page that could not be opened', async () => {
    mockSettings = backgroundSettings(false);
    mockExecution.requestBatteryOptimizationExemption.mockRejectedValue(
      new Error('No activity handles the request'),
    );
    mockExecution.openVendorSettings.mockRejectedValue(new Error('No activity handles the intent'));
    render('android', 36);

    await act(async () => checklistRow('settings-background-battery').props.onPress());
    await act(async () => checklistRow('settings-background-vendor').props.onPress());

    expect(mockShowToast).toHaveBeenCalledTimes(2);
    expect(mockShowToast).toHaveBeenNthCalledWith(1, settingsFailedToast);
    expect(mockShowToast).toHaveBeenNthCalledWith(2, settingsFailedToast);
  });
});

test('other platforms keep the single background settings row without the Android checklist', () => {
  render('ios', '18.7');
  expect(renderer.root.findAllByProps({ testID: 'settings-background-battery' })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'settings-background-vendor' })).toHaveLength(0);
});
