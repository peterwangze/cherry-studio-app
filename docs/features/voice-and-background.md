# Voice And Background

Speech-to-text dictation in the composer, read-aloud TTS playback and cancellation, system
permission prompts, and background/foreground lifecycle transitions (including iOS Live Activity
and Android background generation).

## User Entry

- Voice settings: Sidebar (`testID:sidebar-settings`) -> `testID:settings-voice`.
- iOS progress display: Settings → Notifications → Cherry progress cards.
- Android background execution checklist: Sidebar (`testID:sidebar-settings`) ->
  `testID:settings-notifications`, where battery optimization (`testID:settings-background-battery`)
  and manufacturer background settings (`testID:settings-background-vendor`) each open one system
  page.
- First-run background setup: onboarding step 3 requests notification permission and offers
  `testID:onboarding-background-battery` and `testID:onboarding-background-vendor`; every action is
  skippable.
- In-composer dictation status indicator: `testID:chat-composer-dictation-status` (appears while
  listening or transcribing inside `testID:chat-composer`).
- Desktop pairing paste entry (related background/remote workflow): `testID:desktop-pairing-paste`.

## Verification Driver

- Focused Jest suites:
  - `pnpm test:app -- src/frontend/features/chat/voice/__tests__/DictationStatus.test.ts --runInBand`
  - `src/backend/services/backgroundActivity/__tests__/AndroidBackgroundActivityRuntime.test.ts`
    (lease lifecycle, Wi-Fi lock acquire/release ordering)
  - `src/backend/services/backgroundActivity/__tests__/androidBackgroundNativePatch.test.ts`
    (native manifest permission and background-settings source contract)
  - `src/backend/services/keepAlive/__tests__/KeepAliveCoordinator.test.ts` (battery exemption and
    vendor page delegation plus fallbacks)
  - `src/frontend/features/onboarding/setup/__tests__/NotificationsOnboardingStep.test.tsx` and
    `src/frontend/features/settings/notifications/__tests__/NotificationSettingsScreen.test.tsx`
- Device acceptance: `agent-device` on a device/simulator with microphone permissions configured;
  if hardware audio capture or external speech service credentials are unavailable on simulator,
  explicitly record the audio capture step as `inconclusive`.
- Android background acceptance: run a slow streaming reply against a local OpenAI-compatible mock,
  send the app to background (and separately: screen off plus `dumpsys deviceidle force-idle`), then
  confirm the mock reports every chunk delivered and the transcript holds the full reply.

## Observable Acceptance

- While listening, `testID:chat-composer-dictation-status` ticks elapsed recording duration every
  second and transitions cleanly to transcribing state without leaving an active interval after
  unmount.
- Cancelling read-aloud playback stops audio immediately across both local and DeepSeek engines.
- Sending the app to background and foregrounding mid-task preserves active generation state and
  flushes pending drafts cleanly.
- On Android, a reply that is still streaming when the app leaves the foreground completes without a
  disconnection, including under screen-off deep Doze with battery optimization still applying to the
  app; the foreground service stays `isForeground=true` for the run's duration.
- In Settings → Notifications, battery optimization still applying offers the direct exemption dialog
  (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, this package only); an exempt app opens the
  optimization list instead, and an unreadable state opens the list without prompting.
- Manufacturer background settings opens the OEM autostart/background page when the ROM exposes one
  and otherwise falls back to this app's system details page; a failure surfaces the settings-failure
  toast instead of failing silently.
- Onboarding never blocks: every background action can be skipped, and completing onboarding records
  the setup prompt as seen so it is not repeated.
- Start a chat or painting on iOS 26+ and switch apps. An admitted long task shows its system
  progress card and can be cancelled there. Turning off Cherry progress cards hides only the
  app's fallback cards. On older iOS or after refused admission, the preference controls the
  [Cherry card shown on the Lock Screen and Dynamic Island](../../.github/images/background-activity/ios-dynamic-island.png).
- With two chats and a painting running, open the Home Screen and another app. Cherry occupies one
  compact Dynamic Island. Touch and hold to expand that same surface. Finish one chat while the
  other tasks run: its completion is available in Notification Center without a second top banner.

## Known Pitfalls

- Native system permission alerts must be serialized through `devicePermissions.request`; never
  trigger overlapping microphone/notification/photo prompts simultaneously.
- The foreground service may only start while the Activity is visible (Android 12+), so a run
  admitted from the background legitimately stays unprotected until the next foreground entry; do
  not treat that as a regression.
- The Wi-Fi lock follows the shared foreground service, not individual leases: releasing one task
  must not drop the lock while another task still runs, and the lock must be released before the
  service stops.
- OEM autostart pages are not a public API. Probe each candidate component with
  `resolveActivity` and fall back to app details rather than assuming a package or class exists.
- iOS Simulators lack a reliable physical microphone stream for all speech-recognition backends;
  never substitute a fake success when hardware audio input cannot be exercised.
- Backgrounding suspends `requestAnimationFrame`; timers that must fire across lifecycle boundaries
  (such as draft flush on backgrounding) must listen to `AppState` rather than frame callbacks.

