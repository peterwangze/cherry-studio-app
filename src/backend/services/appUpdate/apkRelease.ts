import { z } from 'zod';

import { createHttpClient, isHttpError } from '@/backend/services/http';
import type { ApkUpdateRelease, AppUpdateResult } from '@/shared/contracts/appUpdate';

import { normalizeReleaseNotes } from './releaseNotes';
import type { UpdateSource } from './updateSource';
import { getUpdateSource } from './updateSource';

const MAX_RETRY_AFTER_MS = 60 * 60_000;
const IMF_FIXDATE =
  /^(?<weekday>[A-Z][a-z]{2}), (?<day>\d{2}) (?<month>[A-Z][a-z]{2}) (?<year>\d{4}) (?<time>\d{2}:\d{2}:\d{2}) GMT$/;
const RFC850_DATE =
  /^(?<weekday>[A-Z][a-z]+), (?<day>\d{2})-(?<month>[A-Z][a-z]{2})-(?<year>\d{2}) (?<time>\d{2}:\d{2}:\d{2}) GMT$/;
const ASCTIME_DATE =
  /^(?<weekday>[A-Z][a-z]{2}) (?<month>[A-Z][a-z]{2}) (?<day>\d{2}| \d) (?<time>\d{2}:\d{2}:\d{2}) (?<year>\d{4})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export type ApkReleaseSource = 'gitcode' | 'github';
type ApkReleaseResult =
  | ({ status: 'available' } & ApkUpdateRelease)
  | Exclude<AppUpdateResult, { status: 'available' }>;
type FetchApkRelease = () => ReturnType<typeof fetchReleaseFromSource>;
type RunApkReleaseCheck = (
  source: ApkReleaseSource,
  fetchRelease: FetchApkRelease,
) => ReturnType<FetchApkRelease>;
const ReleaseSchema = z.object({
  // Any tag string; the source's own pattern decides whether it publishes this release.
  tag_name: z.string(),
  prerelease: z.boolean(),
  release_status: z.string().optional(),
  draft: z.boolean().optional(),
  body: z.string().nullish(),
  assets: z.array(
    z.object({ name: z.string(), type: z.string().optional(), browser_download_url: z.string() }),
  ),
});
const sources = {
  gitcode: {
    api: createHttpClient({
      serviceName: 'AppUpdate',
      operation: 'apk.release',
      baseUrl: 'https://api.gitcode.com/api/v5',
      headers: { Accept: 'application/json' },
      timeoutMs: 10_000,
    }),
    attachments: createHttpClient({
      serviceName: 'AppUpdate',
      operation: 'apk.checksum',
      baseUrl: 'https://gitcode.com',
      // The published asset redirects to a CDN; a slow intercontinental hop must not turn a
      // metadata read into a failed update.
      timeoutMs: 60_000,
    }),
    origin: 'https://gitcode.com',
  },
  github: {
    api: createHttpClient({
      serviceName: 'AppUpdate',
      operation: 'apk.release',
      baseUrl: 'https://api.github.com',
      headers: { Accept: 'application/vnd.github+json' },
      timeoutMs: 10_000,
    }),
    attachments: createHttpClient({
      serviceName: 'AppUpdate',
      operation: 'apk.checksum',
      baseUrl: 'https://github.com',
      timeoutMs: 60_000,
    }),
    origin: 'https://github.com',
  },
} as const;

export async function checkApkRelease(
  currentVersion: string,
  source: ApkReleaseSource,
  signal?: AbortSignal,
  updateSource: UpdateSource = getUpdateSource(),
): Promise<AppUpdateResult> {
  return (await checkApkReleaseWithSource(currentVersion, source, signal, updateSource)).result;
}

export async function checkApkReleaseWithSource(
  currentVersion: string,
  source: ApkReleaseSource,
  signal?: AbortSignal,
  updateSource: UpdateSource = getUpdateSource(),
  runCheck: RunApkReleaseCheck = (_source, fetchRelease) => fetchRelease(),
): Promise<{ source: ApkReleaseSource; result: ApkReleaseResult }> {
  const target = updateSource;
  const { source: resolvedSource, release } = await fetchReleaseWithFallback(
    source,
    target,
    runCheck,
    signal,
  );
  let result: ApkReleaseResult;
  if (!release) {
    result = { status: 'unavailable', reason: 'noRelease' };
  } else if (target.tag.compare(release.latestVersion, currentVersion) <= 0) {
    result = { status: 'upToDate', currentVersion };
  } else {
    result = {
      status: 'available',
      channel: 'apk',
      id: `apk:${release.latestVersion}`,
      currentVersion,
      ...release,
    };
  }
  return { source: resolvedSource, result };
}

export function apkRetryAfterDeadline(error: unknown, now: number): number | undefined {
  if (!isHttpError(error) || error.status !== 429) return undefined;
  const value = error.retryAfter?.replace(/^[ \t]+|[ \t]+$/g, '');
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return now + Math.min(Number(value) * 1000, MAX_RETRY_AFTER_MS);
  const retryAt = parseHttpDate(value, now);
  if (retryAt === undefined) return undefined;
  return Math.min(Math.max(retryAt, now), now + MAX_RETRY_AFTER_MS);
}

function parseHttpDate(value: string, now: number): number | undefined {
  const parts = (IMF_FIXDATE.exec(value) ?? RFC850_DATE.exec(value) ?? ASCTIME_DATE.exec(value))
    ?.groups;
  if (!parts) return undefined;
  const { weekday, day, month, year, time } = parts;
  const monthIndex = MONTHS.indexOf(month);
  const dayOfMonth = Number(day);
  const [hour, minute, second] = time.split(':').map(Number);
  if (hour > 23 || minute > 59 || second > 60) return undefined;
  if (second === 60 && (hour !== 23 || minute !== 59)) return undefined;

  const date = new Date(0);
  date.setUTCHours(hour, minute, Math.min(second, 59));
  const leapSecondMs = second === 60 ? 1000 : 0;
  let fullYear = Number(year);
  if (year.length === 2) {
    // RFC 9110 resolves RFC 850 years within the 100-year window ending 50 years from now.
    const upperLimit = new Date(now);
    upperLimit.setUTCFullYear(upperLimit.getUTCFullYear() + 50);
    fullYear += Math.floor((upperLimit.getUTCFullYear() - fullYear) / 100) * 100;
    const candidate = date.setUTCFullYear(fullYear, monthIndex, dayOfMonth) + leapSecondMs;
    if (candidate > upperLimit.getTime()) {
      fullYear -= 100;
    }
  }
  date.setUTCFullYear(fullYear, monthIndex, dayOfMonth);
  const expectedWeekday = WEEKDAYS[date.getUTCDay()];
  if (
    fullYear < 1900 ||
    date.getUTCMonth() !== monthIndex ||
    date.getUTCDate() !== dayOfMonth ||
    weekday !== (year.length === 2 ? expectedWeekday : expectedWeekday.slice(0, 3))
  ) {
    return undefined;
  }
  return date.getTime() + leapSecondMs;
}

async function fetchReleaseWithFallback(
  source: ApkReleaseSource,
  updateSource: UpdateSource,
  runCheck: RunApkReleaseCheck,
  signal?: AbortSignal,
) {
  const fetchFrom = async (mirror: ApkReleaseSource) => ({
    source: mirror,
    release: await runCheck(mirror, () => fetchReleaseFromSource(mirror, updateSource, signal)),
  });
  signal?.throwIfAborted();
  try {
    return await fetchFrom(source);
  } catch (primaryError) {
    signal?.throwIfAborted();
    if (!isHttpError(primaryError) || primaryError.status !== 429) throw primaryError;
    if (!updateSource.mirrorFallback) throw primaryError;

    const alternate = source === 'gitcode' ? 'github' : 'gitcode';
    try {
      return await fetchFrom(alternate);
    } catch (alternateError) {
      signal?.throwIfAborted();
      // The module records each mirror's cooldown before the fallback selects the reported error.
      if (isHttpError(alternateError) && alternateError.status === 429) {
        const now = Date.now();
        const primaryRetryAt = apkRetryAfterDeadline(primaryError, now);
        const alternateRetryAt = apkRetryAfterDeadline(alternateError, now);
        if (
          primaryRetryAt !== undefined &&
          (alternateRetryAt === undefined || primaryRetryAt > alternateRetryAt)
        ) {
          throw primaryError;
        }
      }
      throw alternateError;
    }
  }
}

async function fetchReleaseFromSource(
  source: ApkReleaseSource,
  updateSource: UpdateSource,
  signal?: AbortSignal,
) {
  let data: unknown;
  try {
    const response = await sources[source].api.request<unknown>({
      method: 'GET',
      path: `/repos/${updateSource.repository}/releases/latest`,
      ...(source === 'gitcode' ? { query: { type: 'latest' } } : {}),
      maxResponseBytes: 512_000,
      signal,
    });
    data = response.data;
  } catch (error) {
    if (isHttpError(error) && error.status === 404) return null;
    throw error;
  }
  const release = ReleaseSchema.parse(data);
  // Malformed metadata is an error, not a missing release: every tag this source rejects at the
  // shape level is malformed for that source.
  if (!updateSource.tag.pattern.test(release.tag_name)) throw new Error('Invalid release tag');
  const latestVersion = updateSource.tag.version(release.tag_name);
  const urls = apkReleaseUrls(release.tag_name, source, updateSource);
  const hasAttachment = (name: string, url: string) =>
    release.assets.some(
      (asset) =>
        asset.name === name &&
        (source !== 'gitcode' || asset.type === 'attach') &&
        asset.browser_download_url === url,
    );
  if (
    release.prerelease ||
    (source === 'gitcode' ? release.release_status !== 'latest' : release.draft !== false) ||
    !hasAttachment(updateSource.apkAssetName(release.tag_name), urls.downloadUrl) ||
    !hasAttachment(updateSource.checksumAssetName, urls.checksumUrl)
  ) {
    return null;
  }
  return { latestVersion, notes: normalizeReleaseNotes(release.body), ...urls };
}

export function assertApkRelease(
  release: ApkUpdateRelease,
  currentVersion: string,
  updateSource?: UpdateSource,
): void {
  const target = updateSource ?? getUpdateSource();
  getApkReleaseSource(release, target);
  if (target.tag.compare(release.latestVersion, currentVersion) <= 0)
    throw new Error('Invalid APK release');
}

function getApkReleaseSource(
  release: ApkUpdateRelease,
  updateSource: UpdateSource,
): ApkReleaseSource {
  let url: URL;
  try {
    url = new URL(release.downloadUrl);
  } catch {
    throw new Error('Invalid APK download URL');
  }
  if (
    url.protocol !== 'https:' ||
    (url.hostname !== 'github.com' && url.hostname !== 'gitcode.com')
  )
    throw new Error('Invalid APK download URL');
  const source = url.hostname === 'gitcode.com' ? 'gitcode' : 'github';
  const prefix = `/${updateSource.repository}/releases/download/`;
  if (!url.pathname.startsWith(prefix)) throw new Error('Invalid APK download URL');
  const segment = url.pathname.slice(prefix.length).split('/')[0];
  if (!segment) throw new Error('Invalid APK download URL');
  const tag = decodeURIComponent(segment);
  if (!updateSource.tag.pattern.test(tag)) throw new Error('Invalid APK tag');
  const urls = apkReleaseUrls(tag, source, updateSource);
  const version = updateSource.tag.version(tag);
  if (
    release.downloadUrl !== urls.downloadUrl ||
    release.checksumUrl !== urls.checksumUrl ||
    release.latestVersion !== version ||
    release.id !== `apk:${version}`
  )
    throw new Error('Invalid APK release');
  return source;
}

export async function readApkChecksum(
  release: ApkUpdateRelease,
  signal: AbortSignal,
  updateSource?: UpdateSource,
): Promise<string> {
  const target = updateSource ?? getUpdateSource();
  const source = getApkReleaseSource(release, target);
  const { data } = await sources[source].attachments.request<string>({
    method: 'GET',
    path: new URL(release.checksumUrl).pathname,
    responseType: 'text',
    maxResponseBytes: 16_384,
    signal,
  });
  const filename = target.apkAssetName(`v${release.latestVersion}`);
  const matches = data.split(/\r?\n/).flatMap((line) => {
    // `sha256sum` writes "hash  name" (binary-mode "*"), but a hand-assembled list may use a
    // single space; both identify the same digest.
    const match = /^([a-fA-F0-9]{64}) [ *]?(\S+)$/.exec(line);
    return match?.[2] === filename ? [match[1]!.toLowerCase()] : [];
  });
  if (matches.length !== 1) throw new Error('Missing or ambiguous APK checksum');
  return matches[0]!;
}

function apkReleaseUrls(tag: string, source: ApkReleaseSource, updateSource: UpdateSource) {
  const base = `${sources[source].origin}/${updateSource.repository}/releases/download/${tag}`;
  return {
    downloadUrl: `${base}/${updateSource.apkAssetName(tag)}`,
    checksumUrl: `${base}/${updateSource.checksumAssetName}`,
  };
}
