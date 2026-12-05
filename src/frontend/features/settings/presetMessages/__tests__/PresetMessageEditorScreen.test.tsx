import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type { PresetMessage } from '@/shared/data/types/presetMessage';

import { PresetMessageEditorScreen } from '../PresetMessageEditorScreen';

const mockBack = jest.fn();
let mockPresetMessage: PresetMessage | undefined;

function presetMessage(patch: Partial<PresetMessage> = {}): PresetMessage {
  return {
    content: 'Thank you very much',
    createdAt: '2026-12-05T10:00:00.000Z',
    id: 'pm-1',
    title: 'Thanks',
    updatedAt: '2026-12-05T10:00:00.000Z',
    ...patch,
  };
}

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ messageId: 'pm-1' }),
  useRouter: () => ({ back: mockBack }),
}));
jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-native-keyboard-controller', () => {
  const { createElement } = jest.requireActual('react');
  return { KeyboardAvoidingView: (props: object) => createElement('KeyboardAvoidingView', props) };
});
jest.mock('@cherrystudio/app-icons/icons/ellipsis', () => jest.requireActual('react-native').View);
jest.mock('@cherrystudio/ui/components', () => {
  const { createElement } = jest.requireActual('react');
  const TextField = Object.assign((props: object) => createElement('TextField', props), {
    Label: (props: object) => createElement('TextFieldLabel', props),
  });
  return {
    Button: (props: object) => createElement('Button', props),
    ContentState: {
      Empty: (props: object) => createElement('ContentStateEmpty', props),
      Error: (props: object) => createElement('ContentStateError', props),
      Loading: (props: object) => createElement('ContentStateLoading', props),
    },
    Input: (props: object) => createElement('Input', props),
    TextField,
    useAlert: () => ({ alert: { confirm: jest.fn(), show: jest.fn() } }),
    useToast: () => ({ toast: { show: jest.fn() } }),
  };
});
jest.mock('@/frontend/appShell/header', () => {
  const { createElement } = jest.requireActual('react');
  return { RouteHeader: (props: object) => createElement('RouteHeader', props) };
});
jest.mock('@/frontend/hooks/presetMessage/usePresetMessages', () => ({
  usePresetMessageApiById: () => ({
    error: undefined,
    isLoading: false,
    presetMessage: mockPresetMessage,
    refetch: jest.fn(),
  }),
  usePresetMessageMutations: () => ({
    createPresetMessage: jest.fn(),
    deletePresetMessage: jest.fn(),
    isCreating: false,
    isDeleting: false,
    isUpdating: false,
    updatePresetMessage: jest.fn(),
  }),
}));

const INPUT = 'Input' as never;

function inputs(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAllByType(INPUT);
}

function saveButton(renderer: ReactTestRenderer): ReactTestInstance {
  return renderer.root.findByProps({ testID: 'preset-message-save' });
}

describe('PresetMessageEditorScreen', () => {
  it('opens on the saved record with nothing to save', () => {
    mockPresetMessage = presetMessage();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<PresetMessageEditorScreen />);
    });

    expect(inputs(renderer).map((input) => input.props.value)).toEqual([
      'Thanks',
      'Thank you very much',
    ]);
    expect(saveButton(renderer).props.disabled).toBe(true);
    act(() => renderer.unmount());
  });

  it('shows the saved record when its refetch replaces a stale cached copy', () => {
    mockPresetMessage = presetMessage();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<PresetMessageEditorScreen />);
    });

    // The editor mounts on the cached pre-save copy, then the by-id refetch delivers the
    // record that was just saved. That is not an edit the user made.
    act(() => {
      mockPresetMessage = presetMessage({
        title: 'Thanks 2',
        updatedAt: '2026-12-05T10:01:00.000Z',
      });
      renderer.update(<PresetMessageEditorScreen />);
    });

    expect(inputs(renderer).map((input) => input.props.value)).toEqual([
      'Thanks 2',
      'Thank you very much',
    ]);
    expect(saveButton(renderer).props.disabled).toBe(true);
    act(() => renderer.unmount());
  });

  it('keeps typed edits when the record is refetched unchanged', () => {
    mockPresetMessage = presetMessage();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<PresetMessageEditorScreen />);
    });
    act(() => inputs(renderer)[0].props.onChangeText('Thanks a lot'));

    // A new object with the same revision is not a newer record.
    act(() => {
      mockPresetMessage = presetMessage();
      renderer.update(<PresetMessageEditorScreen />);
    });

    expect(inputs(renderer)[0].props.value).toBe('Thanks a lot');
    expect(saveButton(renderer).props.disabled).toBe(false);
    act(() => renderer.unmount());
  });
});
