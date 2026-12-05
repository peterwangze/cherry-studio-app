# Fork 维护说明

本仓库是 [CherryHQ/cherry-studio-app](https://github.com/CherryHQ/cherry-studio-app) 的 fork，
在上游之上只保留一个增量功能：**预设消息**（设置页管理 + 聊天输入框 "+" 菜单选择填入/发送）。

本文件只存在于 fork 中，上游没有同路径文件，同步时不会冲突。除本文件和下列增量外，
其余内容与上游保持一致。

## 分支模型

`main` = 上游 `main` + 预设消息增量。采用**合并式跟随**：

- 只做 `git merge upstream/main`，不 rebase、不 force push，历史和已发布的 tag 始终有效。
- `upstream` 远程只跟踪 `main`（`git remote set-branches upstream main`）。
- 同步后 `git diff --stat upstream/main` 就是 fork 的全部增量，应当只有下面"增量清单"里的文件。

## 增量清单

| 类型 | 文件 |
| --- | --- |
| 独有文件 | `src/**/presetMessage*`、`src/**/PresetMessage*`、`src/**/ChatInputPresetMessageSheet*`、`src/app/(drawer)/settings/preset-messages*`、`src/frontend/features/settings/presetMessages/`、`migrations/sqlite-drizzle/0022_preset_message.*`、`docs/features/preset-messages.md` |
| 上游文件中的少量插入 | `apiHandlers.ts`（懒加载路由组）、`createDataServices.ts`（懒加载 getter）、`createAppBootstrapRuntime.ts`、`schemas/index.ts`、`apiSchemas.ts`、`migrations.ts`、`_journal.json`、`migrations.test.ts`（表清单） |
| 界面入口 | `ChatInput.tsx`（1 行）、`ChatInputMenu.tsx`（菜单行 + 面板）、`SettingsScreen.tsx`（1 行）、ChatInput `README.md`、`docs/features/README.md` |
| 文案 | `src/frontend/i18n/locales/*.json`，13 个语言各 27 个键 |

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

自测包只用于模拟器验证。对外发布按 [Local EAS Builds](docs/guides/local-builds.md) 或 EAS 云端构建走。
