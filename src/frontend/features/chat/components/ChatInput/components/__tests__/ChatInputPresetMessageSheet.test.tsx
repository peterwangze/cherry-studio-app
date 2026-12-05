import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { PresetMessage } from '@/shared/data/types/presetMessage';

import { ChatInputPresetMessageSheet } from '../ChatInputPresetMessageSheet';

jest.mock('@cherrystudio/app-icons/icons/list-checks', () => () => null);
jest.mock('@cherrystudio/app-icons/icons/send', () => () => null);
jest.mock('@cherrystudio/ui/components', () => ({
  BottomSheet: ({
    children,
    footer,
    open,
  }: {
    children: ReactNode;
    footer?: ReactNode;
    open: boolean;
  }) => (open ? jest.requireActual('react').createElement('Sheet', {}, children, footer) : null),
  Button: ({ onPress, testID }: { onPress?: () => void; testID?: string }) =>
    jest.requireActual('react').createElement('Button', { onPress, testID }),
}));
const mockInsertText = jest.fn();
const mockSetDraft = jest.fn();
const mockSubmit = jest.fn(async () => undefined);
let mockDraft = '';
jest.mock('@/frontend/components/Composer', () => ({
  useComposerActions: () => ({ setDraft: mockSetDraft }),
  useComposerMeta: () => ({ inputRef: { current: { insertText: mockInsertText } } }),
  useComposerState: () => ({ draft: mockDraft }),
  useComposerSubmit: () => mockSubmit,
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const greeting: PresetMessage = {
  content: 'Hello, how are you?',
  createdAt: '2026-11-01T00:00:00.000Z',
  id: 'pm-1',
  title: 'Greeting',
  updatedAt: '2026-11-01T00:00:00.000Z',
};
const onClose = jest.fn();
const onOpenSettings = jest.fn();
const onSelect = jest.fn(() => true);
const onSubmit = jest.fn();
let renderer: ReactTestRenderer | undefined;

async function render(presetMessages: readonly PresetMessage[]) {
  await act(async () => {
    const tree = (
      <ChatInputPresetMessageSheet
        isLoading={false}
        loadFailed={false}
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        onSelect={onSelect}
        onSubmit={onSubmit}
        open
        presetMessages={presetMessages}
        refetch={jest.fn()}
      />
    );
    if (renderer) renderer.update(tree);
    else renderer = create(tree);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDraft = '';
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
});

test('a row inserts its content at the caret and completes the selection', async () => {
  await render([greeting]);
  act(() => renderer?.root.findByProps({ testID: 'chat-preset-message-pm-1' }).props.onPress());
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(mockInsertText).toHaveBeenCalledWith(greeting.content);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(mockSetDraft).not.toHaveBeenCalled();
  expect(mockSubmit).not.toHaveBeenCalled();
});

test('a rejected selection leaves the composer untouched', async () => {
  onSelect.mockReturnValue(false);
  await render([greeting]);
  act(() => renderer?.root.findByProps({ testID: 'chat-preset-message-pm-1' }).props.onPress());
  expect(mockInsertText).not.toHaveBeenCalled();
});

test('the send control submits the preset after the current draft', async () => {
  mockDraft = 'Earlier text';
  await render([greeting]);
  await act(async () => {
    renderer?.root.findByProps({ testID: 'chat-preset-message-send-pm-1' }).props.onPress();
  });
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onSelect).not.toHaveBeenCalled();
  const text = `Earlier text\n${greeting.content}`;
  expect(mockSetDraft).toHaveBeenCalledWith(text);
  expect(mockSubmit).toHaveBeenCalledWith(text);
});

test('the send control submits a lone preset unchanged', async () => {
  await render([greeting]);
  await act(async () => {
    renderer?.root.findByProps({ testID: 'chat-preset-message-send-pm-1' }).props.onPress();
  });
  expect(mockSetDraft).toHaveBeenCalledWith(greeting.content);
  expect(mockSubmit).toHaveBeenCalledWith(greeting.content);
});

test('an empty list explains where to add presets and keeps the settings action', async () => {
  await render([]);
  expect(
    renderer?.root.findAllByProps({ children: 'chat.presetMessages.empty.description' }).length,
  ).toBeGreaterThan(0);
  act(() =>
    renderer?.root.findByProps({ testID: 'chat-preset-message-open-settings' }).props.onPress(),
  );
  expect(onOpenSettings).toHaveBeenCalledTimes(1);
});

test('a failed load offers a retry instead of the empty state', async () => {
  const refetch = jest.fn();
  await act(async () => {
    renderer = create(
      <ChatInputPresetMessageSheet
        isLoading={false}
        loadFailed
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        onSelect={onSelect}
        onSubmit={onSubmit}
        open
        presetMessages={[]}
        refetch={refetch}
      />,
    );
  });
  expect(
    renderer?.root.findAllByProps({ children: 'chat.presetMessages.empty.description' }),
  ).toEqual([]);
  act(() => renderer?.root.findByProps({ testID: 'chat-preset-message-retry' }).props.onPress());
  expect(refetch).toHaveBeenCalledTimes(1);
});
