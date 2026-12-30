# Playloom 织梦工坊

本机单用户 Web 游戏工作台。使用 Node.js 24 或以上、pnpm 10.33.0、已登录的 Codex CLI 和现代浏览器。

```powershell
pnpm install
pnpm dev
```

打开 http://127.0.0.1:4173/ 。点击「新建游戏」回到空白对话。发送首条消息时，服务端生成 UUID，创建目录并保存 project.json，然后开始调研。用《游戏名》指定名称，或由首句自动提取。Enter 发送，Shift + Enter 换行。可上传图片作为对话参考。右侧可试玩、查看资源、修改文件，顶部可导出 ZIP。解压后通过静态 HTTP 服务运行游戏。

## 新游戏流程

首页和项目对话框均可从 Codex 模型下拉框选择本轮模型。列表由本机 Codex 提供，浏览器记住最近的选择。点击「确认并开始制作」时选中的模型用于该轮全部制作任务。

在输入框中按 Ctrl+V 粘贴图片或文件，或通过附件按钮选择多个文件。发送前可逐个移除。PNG、JPEG 和 WebP 作为图片参考，其余附件提供项目内文件路径。只有附件时也可以发送。

1. 首页的「灵感」与「润色」在浏览器内随机组合。提交后才会调用 Codex，先搜索公开资料，按需提出与玩法、维度、画风、设备相关的问题，不限定题数和选项数。没有可核验的来源时会注明。
2. 在右侧选择答案，也可以在对话框追问、回复偏好或补充要求。方向确定后，点击「生成介绍和效果图」。系统决定未明确的细节，推荐引擎，并保存 `game-intro.md` 和 1～5 张效果图（主图 `concept.png`，按需增加 `concept-2.png` 至 `concept-5.png`）。
3. 点击「重新生成」或发送修改意见可更换方案。刷新后仍可查看待确认的方案。只有点击「确认并开始制作」才会进入资源制作与开发。
4. 确认后，主控先分派资源和开发任务。资源制作、功能开发、集成和打磨分别使用 Codex 原生 Goal。顶部齿轮「设置」可为所有项目指定每个新 Goal 的 Token 上限。默认留空，Playloom 不设上限，账户用量限制仍然有效。设置保存在游戏数据目录的 `.playloom-goal-budget.json`。资源制作、功能开发和日常修改直接使用中文汇报。任务分派和实机验收保留程序需要的结构化数据。调研、策划、效果图、审核和已交付项目的日常修改沿用普通对话。需使用支持 thread/goal/set 和 thread/goal/get 的 Codex CLI 并启用 goals。本机协议测试版本为 0.179.0。
5. 首次制作即使只有一个开发任务也会进入集成和验收。集成任务给出操作序列，工作台用 playwright-core 在独立无头 Chrome 中按目标平台回放桌面、手机横竖屏和平板操作。每次切换设备重新开始，保留开场图、指定步骤截图、结束图及运行异常。操作序列按需安排，建议 100 步内，每步最多等待 30 秒。默认使用已安装的 Chrome，可设置 PLAYLOOM_BROWSER=msedge 使用 Edge。截图保存在项目 .playloom/reviews/ 下，可在制作记录查看，不进入游戏导出包。
6. 独立只读审核对照确认方案、效果图、实机截图及工程文件。未通过时打磨并重新截图复审，默认每次制作最多打磨 5 轮。仍未通过时保留问题，后续继续制作时再次审核。截图仅覆盖指定路线，不代表全流程通关、移动端或音效验收。执行失败后已有文件不会回滚。联网、图像、3D、Spine 和音效能力取决于本机工具、插件及授权。
7. 在「设置」中调整每项目并行数、失败重试和自动打磨轮数，保存于游戏数据目录的 `.playloom-production.json`。下次开始或继续制作时生效，重试或打磨填 0 关闭。主控可安排独立的必需资源和可选资源任务。可选资源受阻或失败时记录缺项、丢弃未合入产物并继续。预算、账户用量和主动暂停对可选任务同样有效。
8. 首次制作期间，Goal 达到预算上限、账户用量受限、暂停或被阻塞时，保留并行工作区，等待手动继续。其他 Codex 调用或浏览器回放失败时，默认每个任务最多自动重试 3 次。手动停止会立即结束重试。制作失败、停止或服务重启后，在对话区点击「继续制作」，系统从项目存档恢复资源交接、任务分派、已完成的开发结果、回放操作和审核意见，从未完成的任务继续。

## 项目结构

- `packages/server` 是 TypeScript 后端，入口为 `src/index.ts`，HTTP 路由和预览在 `src/httpServer.ts`。`src/project` 管理项目目录、项目状态、制作流程和项目存档。`src/codex` 管理 Codex 进程和对话存档。编译产物位于 `packages/server/build`。
- `packages/client` 是 Vue 前端，入口为 src/main.ts。静态产物位于根目录 dist。客户端只通过 workspace 依赖引用服务端的类型契约。
- `pnpm dev` 构建前端并运行 TypeScript 服务。修改源码后重新运行。生产方式使用 `pnpm build` 后执行 `pnpm start`。
- `pnpm check` 检查两端类型。单独构建可用 `pnpm --filter @playloom/client build` 或 `pnpm --filter @playloom/server build`。
- 服务端日志输出到控制台和应用目录下的 `.playloom/logs/playloom.YYYY-MM-DD.log`，按天轮转，最多保留 7 份备份。可通过 `LOG_LEVEL` 调整日志级别，生产环境默认 `INFO`，其他环境默认 `ALL`。
- 默认工作目录为应用目录下的 `./games/`，新项目目录为 `games/<UUID>/`，目录名与项目 ID 一致。修改显示名称不会移动文件夹。每个项目包含 project.json 和 game 子目录，备份时保留整个目录。PORT 控制服务端口，PLAYLOOM_DATA 可指定其他项目根目录。
- 每轮按 Playloom 对话 ID 创建 `CodexThread`，通过 stdio 启动独立的 Codex App Server 进程。首次执行通过 `thread/start` 取得 Codex 线程 ID，续聊从本地 `info.json` 读取该 ID，再调用 `thread/resume`。调研、方案、任务分派和品质审核使用只读权限。制作任务使用完全访问权限（`danger-full-access`），可在当前系统用户权限范围内读写项目外文件、执行命令并访问网络。审批策略为 `never`，不会逐条询问。只用于可信的本机项目，避免导入不可信代码或对外转发端口。停止任务不会撤销已写入内容。
- 游戏以 index.html 为入口。使用相对地址加载本地资源。每项目分配独立的临时预览端口，重启后端口可能变化。预览限制外部请求。editor.html 可提供项目专用工具，通过同源 PUT config.json 保存已有参数。导出包只包含游戏目录，普通静态托管不提供参数写回接口。

## VS Code 调试

用 VS Code 打开工作区根目录，首次使用先执行 `pnpm install`。按 F5 会执行 `pnpm run debug:build`，依次构建带源码映射的后端和前端，随后启动 `packages/server/build/index.js` 并打开 Chrome。调试浏览器使用独立的 `.debug/chrome` 用户目录，停止服务端调试时会一并关闭。服务端可在 `src/httpServer.ts`、`src/project/projectWorkflow.ts` 或 `src/codex/codexThread.ts` 中设置断点。修改代码后重新启动调试。

调试地址为 http://127.0.0.1:4174/ ，前端构建产物位于 `.debug/dist`，后端构建产物位于 `packages/server/build`。F5 调试与正常启动使用同一项目目录，请避免两个实例同时操作同一项目。

## Skill 管理

点击顶栏 Skills 管理全局默认和当前游戏的开关。设置在下次发送时生效，保存在工作区或项目的 .playloom/skills.json。每轮扫描三个目录，同名时项目优先，其次用户，最后内置。

| 来源 | 位置 |
| --- | --- |
| 内置 | `skills/<名称>/SKILL.md` |
| 用户 | `~/.playloom/skills/<名称>/SKILL.md` |
| 项目 | `games/<项目>/.playloom/skills/<名称>/SKILL.md` |

添加 Skill 时在文件开头用 YAML 前言写 name 和 description，正文写具体工作方法，其他参考资料放在同一目录。只安装可信来源。点击刷新按钮可重新扫描。

工作台通过 Codex App Server 的 skills/extraRoots/set 注册已启用目录。策划和正式制作按角色附上已启用的核心 Skill 正文，其他专项 Skill 按任务选用。审核和打磨各自使用独立的长期存档。开关只控制 Playloom 的额外指导，不更改 Codex 自带或独立安装的其他 Skill，也不会清除线程中已有的历史内容。

「当前任务」和「制作记录」分别显示可用数量、CLI 成功读取 SKILL.md 的记录和模型报告使用的名称。部分读取命令不产生结构化读取事件。Skill 提供操作指导，图片生成、浏览器试玩等仍取决于本机实际可用工具。

## 会话与功能

聊天框默认选择「自动识别」。只读主控每次重新规划，根据功能列表、最近对话和项目记忆判断是咨询、延续功能还是新增功能。也可在输入框选择已有功能，或在「功能与记忆」里点「继续维护」。选择持续到手动切回自动识别或切换项目。

- 一个功能保留一个当前维护线程，覆盖设计文档、素材和实现。独立活动各有自己的功能 ID。功能目录为 game/features/<ID>/，包含 design.md 和 assets/。在资源页选中功能后上传，或在对话中指定功能后上传，文件会放入该功能的 assets/。未指定的素材进入游戏根目录。
- 主控使用只读线程。制作任务按 stage 分批，每个项目默认最多同时运行 6 个独立任务，空闲时自动领取同批下一项。涉及同一功能、同一声明文件或写入范围不确定时串行执行。并行工作区只复制声明文件和功能目录，各任务均成功后复制回新增和修改的文件。文件删除由串行任务处理。多任务最后另开一次集成与验证。串行和集成直接修改工程，停止或失败不会回滚磁盘写入。
- 制作线程恢复失败时自动用交接摘要重建一次。CLI 报告的上一轮上下文占用达到 80% 时，下一次维护换新线程。旧线程 ID 保留在 Codex 存档中。计划、集成和线程轮换都会产生额外的 CLI 调用和用量。
- project.json 保存项目聊天、交接摘要、最近任务和关联的 saverIds。功能和任务通过 saverId 引用 Codex 存档。项目目录下 .playloom/memory 保存项目设计、架构、美术、模块及决策，.playloom/tasks 保存每项任务的执行结果。这两部分不参与导出。重启会标记被打断的任务，不自动重跑。

在「创作对话」列表中展开命令可查看脚本、原始命令、工作目录、退出码和输出，失败时默认展开输出。较长的输出默认显示末尾 4096 个字符，展开后可从对应 Saver 按需加载全文。命令和输出会尝试隐藏常见凭据。

每个项目有独立的 CodexManager，负责该项目的所有对话。每段对话保存在 `games/<项目>/.playloom/savers/<saverId>/`，不同项目可以使用相同的 saverId。

- `message.jsonl` 按时间追加记录提示词、附件、流式回复、最终回复、计划和工具调用。
- `info.json` 保存对话 ID、标题、类型、时间、当前 Codex `threadId`、上下文占用及各次执行结果。

同一个项目中，`codex.get(saverId)` 返回同一个 `CodexThread`，它持有一个 `ConversationSaver`。多次调用 `thread.send(...)` 会沿用该对话，每次执行由临时的 `CodexTurn` 处理。`thread.stop()` 只停止当前执行。服务重启后，首次发送时从存档恢复对话。

执行中可用 `await thread.steer('补充要求')` 追加文本指令。启动阶段的指令会等待当前轮次就绪，Codex 确认后作为用户消息写入同一次执行。没有运行中的任务、正在停止或指令被拒绝时，调用会返回错误。

```ts
const thread = codex.get(saverId)
const done = thread.send('调整关卡难度')
await thread.steer('保留第一关的难度')
await done
```

每段新 Codex 对话创建一个 Saver，续聊沿用同一个 Saver。项目用 `agentSaverIds` 和功能的 `saverId` 记录当前对话。上下文达到 80% 或恢复失败时，新线程使用新的 Saver，旧 ID 仍保留在 `saverIds` 中。执行结果的 `saverId` 指向本次实际使用的存档。服务在执行中退出时，已收到的文本仍可读取，本轮显示为「中断」。创作对话摘要从 `project.json` 读取。

- `GET /api/<项目ID>/conversations` 列出项目的 Codex 存档。
- `GET /api/<项目ID>/conversations/<saverId>` 读取某段对话及各次执行。也可通过 `/api/<项目ID>/history` 中任务的 `saverId` 找到对应档案。

备份或移动整个项目目录（含隐藏目录 `.playloom/`）即可保留对话存档。存档不进入游戏预览和导出的 ZIP。


