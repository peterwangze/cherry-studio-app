import ListChecksIcon from '@cherrystudio/app-icons/icons/list-checks';
import SendIcon from '@cherrystudio/app-icons/icons/send';
import { BottomSheet, Button } from '@cherrystudio/ui/components';
import { useFocusEffect } from 'expo-router';
import { type RefObject, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View, type ViewInstance } from 'react-native';

import {
  useComposerActions,
  useComposerMeta,
  useComposerState,
  useComposerSubmit,
} from '@/frontend/components/Composer';
import { usePresetMessagesApi } from '@/frontend/hooks/presetMessage/usePresetMessages';
import type { PresetMessage } from '@/shared/data/types/presetMessage';

type ChatInputPresetMessageSheetProps = {
  isLoading: boolean;
  loadFailed: boolean;
  onClose: () => void;
  onClosed?: () => void;
  onOpenSettings: () => void;
  onSelect: () => boolean;
  /** Closes both tool layers without the focus hand-off a selection performs. */
  onSubmit: () => void;
  open: boolean;
  presetMessages: readonly PresetMessage[];
  refetch: () => void;
  returnFocusRef?: RefObject<ViewInstance | null>;
};

/** Lists saved preset messages; a row inserts at the caret and its send control submits at once. */
export function ChatInputPresetMessageSheet({
  isLoading,
  loadFailed,
  onClose,
  onClosed,
  onOpenSettings,
  onSelect,
  onSubmit,
  open,
  presetMessages,
  refetch,
  returnFocusRef,
}: ChatInputPresetMessageSheetProps) {
  const { t } = useTranslation();
  const { inputRef } = useComposerMeta();
  const { draft } = useComposerState();
  const { setDraft } = useComposerActions();
  const submit = useComposerSubmit();
  const initialFocusRef = useRef<ViewInstance>(null);
  useFocusEffect(
    useCallback(
      () => () => {
        onClose();
      },
      [onClose],
    ),
  );

  function insert(message: PresetMessage) {
    if (!open || !onSelect()) return;
    inputRef.current?.insertText(message.content);
  }

  function send(message: PresetMessage) {
    if (!open) return;
    onSubmit();
    const text = draft ? `${draft}\n${message.content}` : message.content;
    // A composer that cannot send keeps the preset as the draft instead of dropping the tap.
    setDraft(text);
    void submit(text);
  }

  const isEmpty = !isLoading && !loadFailed && presetMessages.length === 0;
  const content = (
    <ScrollView
      className="min-h-0 flex-1"
      contentContainerClassName="gap-1 px-5 py-2"
      keyboardDismissMode="none"
      keyboardShouldPersistTaps="always"
    >
      {loadFailed ? (
        <View className="gap-2 px-3 py-2">
          <Text className="text-sm text-muted-foreground">
            {t('settings.presetMessages.loadFailed')}
          </Text>
          <Button onPress={refetch} size="sm" testID="chat-preset-message-retry" variant="ghost">
            {t('common.retry')}
          </Button>
        </View>
      ) : null}
      {isEmpty ? (
        <View className="gap-2 px-3 py-2">
          <Text className="text-sm text-muted-foreground">
            {t('chat.presetMessages.empty.description')}
          </Text>
        </View>
      ) : null}
      {presetMessages.map((message, index) => (
        <Pressable
          accessibilityHint={t('chat.presetMessages.insertHint')}
          accessibilityLabel={message.title}
          accessibilityRole="button"
          className="min-h-14 flex-row items-center gap-3 rounded-xl px-3 py-2 active:bg-secondary-active"
          key={message.id}
          onPress={() => insert(message)}
          ref={index === 0 ? initialFocusRef : undefined}
          testID={`chat-preset-message-${message.id}`}
        >
          <ListChecksIcon className="size-5 text-foreground" />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-base text-foreground" numberOfLines={1}>
              {message.title}
            </Text>
            <Text className="text-xs text-muted-foreground" numberOfLines={1}>
              {message.content}
            </Text>
          </View>
          <Button
            accessibilityLabel={t('chat.presetMessages.send', { title: message.title })}
            icon={<SendIcon className="size-4 text-foreground" />}
            onPress={() => send(message)}
            shape="pill"
            size="xs"
            variant="ghost"
            testID={`chat-preset-message-send-${message.id}`}
          />
        </Pressable>
      ))}
    </ScrollView>
  );

  return (
    <BottomSheet
      footer={
        <Button onPress={onOpenSettings} testID="chat-preset-message-open-settings">
          {t('chat.presetMessages.empty.action')}
        </Button>
      }
      onClosed={onClosed}
      initialFocusRef={initialFocusRef}
      onClose={onClose}
      open={open}
      presentation="overlay"
      returnFocusRef={returnFocusRef}
      sizes={['large', 'full']}
      testID="chat-preset-message-sheet"
      title={t('chat.presetMessages.title')}
    >
      {content}
    </BottomSheet>
  );
}

/** Reads the preset list here; the sheet receives presentation and callbacks only. */
export function ChatInputPresetMessagePanel({
  onClose,
  onClosed,
  onOpenSettings,
  onSelect,
  onSubmit,
  open,
  returnFocusRef,
}: {
  onClose: () => void;
  onClosed?: () => void;
  onOpenSettings: () => void;
  onSelect: () => boolean;
  onSubmit: () => void;
  open: boolean;
  returnFocusRef: RefObject<ViewInstance | null>;
}) {
  const { error, isLoading, presetMessages, refetch } = usePresetMessagesApi();

  return (
    <ChatInputPresetMessageSheet
      isLoading={isLoading}
      loadFailed={Boolean(error)}
      onClose={onClose}
      onClosed={onClosed}
      onOpenSettings={onOpenSettings}
      onSelect={onSelect}
      onSubmit={onSubmit}
      open={open}
      presetMessages={presetMessages}
      refetch={() => void refetch()}
      returnFocusRef={returnFocusRef}
    />
  );
}
