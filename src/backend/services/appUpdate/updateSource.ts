import Constants from 'expo-constants';

import type { ApkReleaseSource } from './apkRelease';

/**
 * Where installed-package updates come from. Upstream publishes one architecture-neutral APK to
 * `CherryHQ/cherry-studio-app`; this fork publishes one APK per ABI to its own repository and tags
 * releases with a fork suffix (`v0.7.0-preset-messages.2`).
 *
 * This is a real transport contract: the download and checksum URLs are rebuilt from it and every
 * release is revalidated against them before a transfer starts, so it must describe exactly what
 * the publishing pipeline writes.
 */
export type UpdateSource = {
  /** `owner/name` on the hosting service. */
  readonly repository: string;
  /** Release tags this source treats as installable, and their ordering. */
  readonly tag: TagFormat;
  /** The release asset carrying the APK, resolved from the tag. */
  readonly apkAssetName: (tag: string) => string;
  /** The release asset listing SHA-256 digests, resolved from the tag. */
  readonly checksumAssetName: string;
  /**
   * Whether a rate-limited mirror may switch to the other hosting service. GitCode republishes
   * upstream artefacts only, so a fork release must never fall back to it.
   */
  readonly mirrorFallback?: boolean;
};

type TagFormat = {
  /** Matches a release tag and captures the version for display and ordering. */
  readonly pattern: RegExp;
  /** Raw version text of a tag, used in asset names and release notes lookups. */
  readonly version: (tag: string) => string;
  /** Orders two version texts; a positive result means the left one is newer. */
  readonly compare: (left: string, right: string) => number;
  /**
   * Validates the version an installed build reports and returns the upstream base that the
   * store minimum applies to. Throws when the report cannot be ordered against this source.
   */
  readonly installed: (version: string) => string;
};

export const UPSTREAM_SOURCE: UpdateSource = {
  repository: 'CherryHQ/cherry-studio-app',
  tag: {
    pattern: /^(?<tag>v?\d+\.\d+\.\d+)$/,
    version: (tag) => tag.replace(/^v/, ''),
    compare: compareUpstreamVersions,
    installed: (version) => {
      parseNumericVersion(version);
      return version;
    },
  },
  apkAssetName: (tag) => `cherry-studio-${tag.replace(/^v/, '')}-android.apk`,
  checksumAssetName: 'SHA256SUMS',
  mirrorFallback: true,
};

const FORK_TAG = /^(?<tag>v?(?<base>\d+\.\d+\.\d+)-(?<suffix>[0-9A-Za-z.-]+)\.(?<revision>\d+))$/;

/**
 * Fork releases iterate on an upstream version: `v0.7.0-preset-messages.1`, `.2`, and so on.
 * A bare `v0.7.0` tag is the upstream shape and never published by the fork, so it is rejected
 * here rather than silently compared against the fork series.
 *
 * An installed build reports its revision as a fourth numeric component (`0.7.0.2`) because
 * Expo's native generation only rewrites a version name made of digits and dots.
 */
export const FORK_SOURCE: UpdateSource = {
  repository: 'peterwangze/cherry-studio-app',
  tag: {
    pattern: FORK_TAG,
    version: (tag) => tag.replace(/^v/, ''),
    compare: compareForkVersions,
    // Release builds encode the revision in the version name, so the installed base is what a
    // store minimum applies to; a build from before that convention reports the bare upstream
    // version.
    installed: (version) => parseForkVersion(version).base,
  },
  apkAssetName: (tag) => {
    const match = FORK_TAG.exec(tag);
    if (!match?.groups?.suffix) throw new Error('Invalid fork release tag');
    return `cherry-studio-${tag.replace(/^v/, '')}-android-${supportedAbi()}.apk`;
  },
  checksumAssetName: 'SHA256SUMS',
  mirrorFallback: false,
};

/** The ABI whose APK this device can install; every fork release publishes one per value. */
export function supportedAbi(): 'arm64-v8a' | 'x86_64' {
  // Loaded on demand: `expo-device` pulls in the full Expo runtime, which backend composition and
  // most tests never need. An unreadable list behaves like no supported ABI.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native-module load
  const Device = require('expo-device') as typeof import('expo-device');
  const architectures = Device.supportedCpuArchitectures ?? [];
  // `SUPPORTED_ABIS` is ordered by preference: an x86_64 emulator that can also run ARM code lists
  // arm64-v8a behind x86_64, and installing the ARM build there would still be the wrong choice.
  // So take the first ABI this source publishes rather than a fixed preference.
  for (const architecture of architectures) {
    if (architecture === 'arm64-v8a' || architecture === 'x86_64') return architecture;
  }
  // Devices that report nothing installable still need one deterministic choice.
  throw new Error('This device has no supported CPU architecture for updates');
}

/**
 * Always downloads from GitHub, even in mainland China. The GitCode mirror only republishes
 * upstream artefacts, so a device in that region must not fall back to it for a fork build.
 */
export function updateSources(source: UpdateSource): Record<ApkReleaseSource, UpdateSource> {
  return { github: source, gitcode: source };
}

/** The source this build publishes to; a fork build declares itself through its Expo config. */
export function getUpdateSource(): UpdateSource {
  return Constants.expoConfig?.extra?.appUpdateSource === 'fork' ? FORK_SOURCE : UPSTREAM_SOURCE;
}

function compareUpstreamVersions(left: string, right: string): number {
  const leftParts = parseNumericVersion(left);
  const rightParts = parseNumericVersion(right);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index++) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/**
 * Compares the fork series. An upstream base version orders first, so every fork release of a
 * newer base beats every release of an older one; within one base the revision decides. A build
 * from before the fork encoded revisions reports the bare base and sorts below every release of
 * that base instead of failing the whole check.
 */
function compareForkVersions(left: string, right: string): number {
  const leftTag = parseForkVersion(left);
  const rightTag = parseForkVersion(right);
  const base = compareUpstreamVersions(leftTag.base, rightTag.base);
  if (base !== 0) return base;
  if (leftTag.suffix && rightTag.suffix && leftTag.suffix !== rightTag.suffix) {
    throw new Error('Cannot compare fork releases with different suffixes');
  }
  // An absent revision means an untagged legacy build, which predates revision 0.
  return Math.sign((leftTag.revision ?? -1) - (rightTag.revision ?? -1));
}

type ForkVersion = { base: string; suffix?: string; revision?: number };

function parseForkVersion(version: string): ForkVersion {
  const normalized = `v${version.replace(/^v/, '')}`;
  const tagged = FORK_TAG.exec(normalized);
  if (tagged?.groups?.base && tagged.groups.suffix && tagged.groups.revision) {
    return {
      base: tagged.groups.base,
      suffix: tagged.groups.suffix,
      revision: Number(tagged.groups.revision),
    };
  }
  // Installed fork builds report `0.7.0.2`; a build from before that convention reports `0.7.0`.
  const installed = /^v?(?<base>\d+\.\d+\.\d+)(?:\.(?<revision>\d+))?$/.exec(normalized);
  if (installed?.groups?.base) {
    return installed.groups.revision === undefined
      ? { base: installed.groups.base }
      : { base: installed.groups.base, revision: Number(installed.groups.revision) };
  }
  throw new Error('Invalid fork release version');
}

function parseNumericVersion(value: string): number[] {
  if (!/^\d+(?:\.\d+){0,3}$/.test(value)) throw new Error('Invalid release version');
  const parts = value.split('.').map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part))) throw new Error('Invalid release version');
  return parts;
}
