# Fork 维护说明

本仓库是 [CherryHQ/cherry-studio-app](https://github.com/CherryHQ/cherry-studio-app) 的 fork，
在上游之上只保留两个增量功能：**预设消息**（设置页管理 + 聊天输入框 "+" 菜单选择填入/发送）
和**后台运行能力完善**（Android 电池优化直接授权、厂商后台设置深链、Wi-Fi 锁、首次引导与
设置页检查清单）。

本文件只存在于 fork 中，上游没有同路径文件，同步时不会冲突。除本文件和下列增量外，
其余内容与上游保持一致。

## 分支模型

`main` = 上游 `main` + 预设消息与后台运行增量。采用**合并式跟随**：

- 只做 `git merge upstream/main`，不 rebase、不 force push，历史和已发布的 tag 始终有效。
- `upstream` 远程只跟踪 `main`（`git remote set-branches upstream main`）。
- 同步后 `git diff --stat upstream/main` 就是 fork 的全部增量，应当只有下面"增量清单"里的文件。

## 增量清单

| 类型 | 文件 |
| --- | --- |
| 独有文件 | `src/**/presetMessage*`、`src/**/PresetMessage*`、`src/**/ChatInputPresetMessageSheet*`、`src/app/(drawer)/settings/preset-messages*`、`src/frontend/features/settings/presetMessages/`、`migrations/sqlite-drizzle/0022_preset_message.*`、`docs/features/preset-messages.md` |
| 上游文件中的少量插入 | `apiHandlers.ts`（懒加载路由组）、`createDataServices.ts`（懒加载 getter）、`createAppBootstrapRuntime.ts`、`schemas/index.ts`、`apiSchemas.ts`、`migrations.ts`、`_journal.json`、`migrations.test.ts`（表清单） |
| 界面入口 | `ChatInput.tsx`（1 行）、`ChatInputMenu.tsx`（菜单行 + 面板）、`SettingsScreen.tsx`（1 行）、ChatInput `README.md`、`docs/features/README.md` |
| 后台运行（原生） | `modules/system-integration/android/src/main/AndroidManifest.xml`（新增 `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`）、`BackgroundExecution.kt`（直接授权、厂商后台深链、Wi-Fi 锁）、`SystemIntegrationModule.kt`、`modules/system-integration/types.ts` |
| 后台运行（接线与界面） | `src/shared/contracts/backgroundExecution.ts`、`src/backend/services/keepAlive/KeepAliveCoordinator.ts`、`src/backend/services/backgroundActivity/AndroidBackgroundActivityRuntime.ts`、`src/frontend/features/onboarding/setup/{NotificationsOnboardingStep.tsx,useOnboardingProgress.ts}`、`src/frontend/features/settings/notifications/NotificationSettingsScreen.tsx`、`src/frontend/features/settings/SettingsScreen.tsx`、`preferenceSchema.ts`（新增 `app.background_run_setup.seen`）、`docs/features/voice-and-background.md` |
| 文案 | `src/frontend/i18n/locales/*.json`，13 个语言各 27 个预设消息键 + 1 个 `backgroundRun.android.requestBatteryExemption` |

后台运行的实现要点（同步上游时若这些文件被重构，按新结构重新接线）：

- Wi-Fi 锁跟随**共享前台服务**，不是单个租约：一个任务结束不能释放仍有其他任务在跑时的锁，
  且必须在服务停止前释放。
- 厂商自启动页不是公开 API，逐个候选组件用 `resolveActivity` 探测，全部不可用时降级到应用详情页。
- 引导完成时写 `app.background_run_setup.seen`（不是上游的 `app.background_run_guidance.seen`），
  老用户升级后该键为未看过，首次受保护运行时才会提示。

## 同步步骤

```bash
git fetch upstream
git merge upstream/main        # 冲突只可能出现在上面的清单里
pnpm install --frozen-lockfile # 依赖或 pnpm 配置变化后从干净的 node_modules 安装
git diff --stat upstream/main  # 复核：增量应当仍然只有清单里的文件
```

1. **解决冲突**：上游文件以上游为准，再把清单里对应的插入行加回去。上游若重构了 "+" 菜单、
   数据服务注册或设置页骨架，按上游的新写法重新接线（0.7.0 同步时三种情况都遇到过）。
2. **迁移顺延**：上游每新增一个迁移，编号就会与 `0022_preset_message` 相邻或相撞。处理方式是
   删除 fork 的 `.sql` 和 `_snapshot.json`，以上游最新快照为基线重新生成到队尾，再把
   **原 SQL 的字节原样复制**进新文件，并保留建表语句的 `IF NOT EXISTS` 与末尾补建索引的语句。
   SQL 内容一字都不能变：备份清单记录每个迁移的 SHA-256，改动会让已发布的备份不兼容。
   发布后更不要编辑，连注释也算。
3. **验证**（仓库根目录执行）：
   - `NODE_OPTIONS=--max-old-space-size=12288 pnpm typecheck`（TypeScript 6 下默认 4GB 堆不够）。
   - `pnpm exec oxlint`、`pnpm exec expo lint`、`pnpm i18n:check`、`pnpm verify:features`。
   - 迁移回归：`src/backend/data/db/__tests__/presetMessageMigration.test.ts`（全新安装、从官方版
     升级、从 fork 首个版本升级三条路径）以及同目录的 `migrationRunner`、`backup*` 套件。
   - 聊天输入框：`src/frontend/features/chat/components/ChatInput`。
   - 设置页增删改：`src/frontend/features/settings/presetMessages`、`src/frontend/hooks/presetMessage`。
   - 本机路径含 `android` 时，jest 配置里的 `/android/` 规则会匹配仓库自身路径并忽略全部测试，需要去掉
     这一项、显式覆盖其余规则。Git Bash 会把以 `/` 开头的参数改写成 `C:\Program Files\Git\...`，规则形同虚设，
     所以要加 `MSYS_NO_PATHCONV=1`（PowerShell 不需要）。先用 `--listTests` 自检，结果里不应出现
     `packages\ai-runtime` 和 `__tests__\_*`（它们在上游规则里本就被排除）：
     `MSYS_NO_PATHCONV=1 pnpm exec jest --listTests --testPathIgnorePatterns "/node_modules/" "/.context/" "/ios/" "/packages/ai-runtime/" "/__tests__/_"`，
     跑测试时把 `--listTests` 换成测试路径即可。
4. **推送**：`git push origin main`。上游的提交常含 workflow 文件，`gh` 的令牌默认没有
   `workflow` 权限会被 GitHub 拒绝，因此推送走 SSH（本仓库本地配置已把 `github.com` 的推送
   重写到 `ssh://git@ssh.github.com:443/`）。

## 已知环境差异（Windows）

以下检查在 Windows 上会对**上游自有文件**报错，与 fork 增量无关，同步时不必试图修复：
`pnpm design:check`、`pnpm ui:check-boundaries`（路径分隔符导致豁免名单不匹配），
`pnpm skills:check`（`core.symlinks=false` 时符号链接被检出为普通文件），
以及 `scripts/__tests__` 中依赖符号链接、clang 或 POSIX 路径的套件。`pnpm check:changed` 的封装脚本
在 Git Bash 里按名字拉不起 `pnpm`（`spawnSync pnpm ENOENT`），直接执行等价的
`pnpm exec oxlint <文件>`、`pnpm exec eslint <文件>` 和 `pnpm typecheck:app` 即可。

## 本机打 APK 自测（Windows）

`android/` 是 `expo prebuild` 的产物，不在版本库里，新克隆要先生成再打包：

```bash
PROFILE=preview pnpm exec expo prebuild --clean --platform android --no-install
cd android && ./gradlew assembleRelease
```

产物是 `android/app/build/outputs/apk/release/app-release.apk`（`PROFILE=preview` 对应包名
`com.cherryai.cherrystudio_app.preview`）。0.7.0 在 Windows 上会依次遇到两个与 fork 增量无关的障碍：

1. **libssh2 解包**：`modules/ssh/prepareLibssh2.cjs` 调用 `tar`，Git Bash 自带的 GNU tar 把
   `D:\...` 当成远程主机（`Cannot connect to D: resolve failed`）。让 Windows 自带的 tar 优先，
   手动跑一次填好缓存，之后 Gradle 会直接复用：
   `PATH="/c/Windows/System32:$PATH" node modules/ssh/prepareLibssh2.cjs`。
2. **Metro 路径分隔符**：`metro.config.js` 里 `browserRedirect` 的正则只匹配 `/`，Windows 路径匹配不上，
   `createBundleReleaseJsAndAssets` 报 `Unable to resolve module node:os from @libp2p/utils`。
   构建前在本地把 `context.originModulePath` 和 `path.relative(...)` 的结果
   `.split(path.sep).join('/')`，**不要提交**这处改动。

## 应用内检查更新

fork 版自带自更新：设置 → 关于 → 检查更新，指向本仓库的 GitHub Release，应用内下载并拉起系统
安装器。上游那条链路本来就有，fork 只换了源并打开开关，因此同步上游时要复核这四处：

| 位置 | fork 的行为 |
| --- | --- |
| `app.config.ts` | `FORK_UPDATE_SOURCE=true` 时写入 `extra.appUpdateSource='fork'`，允许 `preview` 开启 APK 更新，并用 `APP_VERSION` 覆盖安装包的 versionName |
| `eas.json` | preview profile 带 `APK_UPDATES_ENABLED=true`、`FORK_UPDATE_SOURCE=true` |
| `scripts/withAppUpdates.js` | 写入 manifest 元数据 `expo.modules.appupdate.FORK_UPDATE_SOURCE`，原生据此跳过「必须是 `production-apk` 渠道」的判断 |
| `modules/app-update/.../AppUpdateModule.kt` | 该元数据为 true 时直接允许 APK 安装（否则只有 `production-apk` 或 debuggable 空渠道允许） |
| `src/backend/services/appUpdate/updateSource.ts` | fork 源 = `peterwangze/cherry-studio-app`，tag 形如 `v<上游版本>-preset-messages.<n>`，按「上游版本 → 序号」比较；安装版本是四段数字 `0.7.0.<n>`，也能与裸版本 `0.7.0`（早期构建）比较；资产按本机 ABI 列表顺序选 `arm64-v8a` / `x86_64` |
| `src/backend/services/appUpdate/appUpdateChannel.ts` | 第 4 个参数为 fork 标记时直接返回 `apk` 渠道 |

JS 侧和原生侧是**两道独立的门**，缺任何一道都会得到「此安装不支持该更新方式」：JS 看
`extra.appUpdateSource`，原生看 manifest 元数据。两者都由同一个 `FORK_UPDATE_SOURCE` 开关生成，
所以只要构建时带上它就不会分叉。

**发布时必须遵守**（否则应用内更新装不上或被判为旧版）：

0. 构建自更新版本时，环境变量要同时传给 **prebuild 和 Gradle**：

   ```bash
   export PROFILE=preview FORK_UPDATE_SOURCE=true APK_UPDATES_ENABLED=true \
     ANDROID_VERSION_CODE=<n> APP_VERSION=<上游版本>.<fork 序号>
   pnpm exec expo prebuild --clean --platform android --no-install
   cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=<abi>
   ```

   `android/` 里嵌的 `assets/app.config` 是 Gradle 的 `createBundleReleaseJsAndAssets` 阶段
   重新生成的，只给 prebuild 传变量会让产物回退成 `production` / `upstream`，表现为关于页
   没有「检查更新」入口。判断方法：解出 APK 内的 `assets/app.config`，确认
   `extra.appUpdateSource` 是 `fork`。
1. `APP_VERSION` 用**四段数字**：前三段是上游版本，第 4 段是 fork 序号，必须与 tag 的 `.n`
   一致——tag `v0.7.0-preset-messages.2` 对应 `APP_VERSION=0.7.0.2`。更新检查拿它和 latest
   release 的 tag 比较；漏传会退回 `app.json` 的 `0.7.0`，已是最新版的用户也会被判为有更新
   （下载后卡在原生 versionCode 校验）。不能直接把 tag 原文写进 versionName：Expo 的
   prebuild 只匹配 `[\d.]+`，带字母会中断生成。
2. `versionCode` 逐版递增。`app.json` 里有基线值，本地打包用 `ANDROID_VERSION_CODE=<n>` 覆盖；
   原生 `AppUpdateModule.validateApk` 要求新包 `versionCode` 严格大于已装版本。
3. tag 用 `v<上游版本>-preset-messages.<n>`，序号在同一上游版本内递增；更换功能后缀会让版本
   比较直接报错，这是有意的。
4. 资产名必须是 `cherry-studio-<tag 去掉 v>-android-<abi>.apk`，并附 `SHA256SUMS`；应用按本机
   ABI 列表的**优先顺序**选第一个可用的 `arm64-v8a` / `x86_64`（x86_64 模拟器同时列出
   arm64-v8a 时仍选 x86_64），文件名必须与资产名完全一致。`SHA256SUMS` 每行
   `hash 文件名`，分隔符单空格、双空格或 ` *` 都接受。
5. 覆盖安装依赖签名一致：沿用本机 `~/.android/debug.keystore`，换机器或证书重建后旧用户无法
   就地升级。
6. fork 只从 GitHub 读发布，不回退 GitCode（那里没有 fork 的资产）。国内网络需能访问
   `api.github.com` 与 `github.com`。

`0.7.0-preset-messages.1` 发布于 `APP_VERSION` 约定之前，versionName 是裸的 `0.7.0`。更新检查
把这种裸版本视为同一上游版本的旧版，所以老用户仍会被提示升级到后续 fork 版本；装过一次带
序号的版本后就按 tag 精确比较。`versionCode` 同理：必须在**首次发布带自更新的版本之前**就已经
高于已装的旧包；已装旧版（versionCode 1）的用户需要手动安装一次新包才能进入自更新轨道。

## 发布 fork 版本

fork 没有上游的 EAS 凭据和自建 Mac 构建机，走不了 [Native Releases](docs/guides/cloud-releases.md)
的流程。沿用首版的做法：本地构建 preview 变体（包名 `.preview`，不上报 Sentry，也不检查安装包更新），
按架构拆成两个 APK。发布说明只写在 GitHub Release 里，不提交到仓库。

1. **构建**：在自测环境里按架构各构建一次，每次构建后先把 `app-release.apk` 按发布命名另存。
   自更新版本要按上面「应用内检查更新」第 0 条同时传入 `FORK_UPDATE_SOURCE`、`APP_VERSION`
   和递增的 `ANDROID_VERSION_CODE`，否则新包既不会被识别为自己的发布，也会被判为不比旧包新。

   ```bash
   cd android
   ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
   ./gradlew :app:assembleRelease -PreactNativeArchitectures=x86_64
   ```

   切换架构前先删除 `app/build/intermediates/incremental/` 下的 `packageRelease` 和
   `mergeReleaseJniLibFolders`，否则 `:app:packageRelease` 的增量打包会失败。
2. **校验**：用 `aapt2 dump badging` 确认包名、版本和 `native-code`，用
   `apksigner verify --print-certs` 确认证书。覆盖安装依赖本机 `~/.android/debug.keystore`
   的调试证书：换机器或证书被重新生成后，签出的包无法覆盖安装旧版本。
3. **命名**：tag 用 `v<上游版本>-preset-messages.<序号>`，APK 用
   `cherry-studio-<tag 去掉 v>-android-<架构>.apk`，另附 `SHA256SUMS`，与上一个 Release 保持一致。
4. **推送 tag**：上游的 `Release` 工作流由 `v*.*.*` 的 tag 触发，fork 的 tag 也会匹配。它依赖
   fork 里没有的 Mac 构建机，永远跑不完；其中在 GitHub 机器上执行的 PR CI 可以当作一次独立的
   Linux 验证，看完结果就取消该运行，或者直接禁用它：`gh workflow disable release.yml --repo <fork>`。
5. **发布**：先建草稿上传资产，核对大小和校验值后再公开。
