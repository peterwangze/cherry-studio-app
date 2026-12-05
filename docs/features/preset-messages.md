# Preset Messages

Fork-only feature (peterwangze/cherry-studio-app): user-authored reusable messages, managed in
Settings and offered in the standard chat composer's plus menu.

## User Entry

- Settings: `testID:sidebar-settings` → `testID:settings-preset-messages`, then
  `testID:preset-message-save` in the editor (`/settings/preset-messages/new` or an existing
  message). The list offers add, edit and delete; delete asks for confirmation.
- Chat: open the plus menu with `testID:composer-menu`, then `testID:chat-composer-preset-messages`
  (`testID:chat-preset-message-sheet`).
  - A row (`testID:chat-preset-message-`) inserts its content at the caret for editing.
  - The row's send control (`testID:chat-preset-message-send-`) submits the preset.
  - `testID:chat-preset-message-open-settings` opens the settings list after both sheets close.

## Verification Driver

- Jest: `ChatInputPresetMessageSheet.test.tsx`, `PresetMessageService.test.tsx`,
  `presetMessageMigration.test.ts` (fresh install, upgrade from upstream 0.7.0, and upgrade from
  the first fork release, whose retired `0013_boring_stingray` migration predates this one),
  `PresetMessageEditorScreen.test.tsx` and `usePresetMessages.test.tsx` (the editor adopts the
  saved record when it reopens).
- Device: install over the previous build, create a preset, then insert and send it from a chat.
- i18n resource contract check: `pnpm i18n:check`.

## Observable Acceptance

- A created preset appears in the settings list and in the plus menu sheet.
- Inserting places the preset content in the composer without sending; sending clears the composer
  and the message appears in the transcript.
- Reopening an edited preset shows the saved title and content with Save disabled.
- Deleting a preset removes it from the settings list and from the plus menu sheet.
- Presets survive an app restart and an upgrade from the previous fork release.

## Known Pitfalls

- The migration is the fork's only bundled migration and must stay last in the journal. When
  upstream adds one, move it after the new entry without changing its bytes: backups record the
  SQL digest of every migration.
- The plus menu is offered in standard mode only; image chat and minimal mode do not list presets.
