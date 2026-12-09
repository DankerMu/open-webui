# Plan 3：智能体平台（智能体、智能体团队与对外任务服务）

Status: proposed（设计稿，未实现）。2026-12-08 用户在一次对话里经十余轮更正确认了需求，结论见文末 Decision Ledger。

## Goal

把 Open WebUI 的"工作空间自定义模型"改造成用户可见的智能体平台：

- 员工和管理员都能创建**智能体**，给它配提示词、大模型、知识库、工具和 Skill，并发布到**智能体中心**供所有人召唤。
- 员工能创建、上传并管理自己的 **Skill**，发布到**技能中心**供所有人使用或下载。
- **智能体团队**由一个**团队领导**和若干**成员**组成：团队领导提出任务列表，默认经用户确认后成员并行工作，用户能实时看到每个成员的过程。
- 管理员能把选定的智能体和团队开放给公司内网的其他团队，对方通过**任务接口**和命令行工具调用，能力与网页里完全一致。

## Scope

- 工作空间改造：智能体中心、技能中心、知识库三个入口；界面用词改为智能体、智能体团队、大模型。
- 智能体：绑定上传 Skill；发布规则；知识库"随附"或"使用者自配"。
- Skill：员工上传与自管、归属、添加后启用、技能中心、下载；两种 Skill 在界面上合并。
- 智能体团队：成员引用、任务列表与确认、并行派发、成员共用团队领导的沙箱和工作区文件、成员过程实时可见。
- 对外任务服务：调用方账号与密钥、开放范围、任务接口、命令行工具、文件上传与取回、管理员审计视图。
- OCU 仓库的配套改动：成员聊天解析到团队领导的工作区、并发冲突修复、读取智能体绑定的上传 Skill。

## Not In Scope

- 成员之间直接发消息；成员向团队领导提交计划等审批；团队套团队。
- 员工把智能体或 Skill 分享给指定的人或分组。员工的分享只有"所有人可见"一种；管理员保留现有的授权对话框（Design 第 1 节）。
- 带脚本 Skill 的审核。用户已接受风险（Ledger 9）。
- 对外服务的用量统计、限额和额外的网络加固；面向公司外部的访问。
- 员工用个人密钥从外部工具调用自己的智能体。
- MCP 形式的对外接口。
- 让主智能体或普通智能体获得委派或定时器能力。`subagents.enable` 保持关闭（见 Assumptions）。
- 与上游 Open WebUI 同步（[分叉决策](../decisions/implemented/process/2026-12-08-hard-fork-from-upstream.md)）。

## What Already Exists

行号是 2026-12-08 `main`（`588554b2fa`）上的；OCU 路径相对兄弟目录 `open-computer-use`，行号取自它当时的检出 `c82bc77d`。

### 智能体就是现有的自定义模型

- `model` 表的一行，`base_model_id` 非空即自定义模型（`backend/open_webui/models/models.py:117-130`）。`meta` 是自由 JSON，已有键：`knowledge`、`toolIds`、`skillIds`、`suggestion_prompts`、`capabilities`、`builtinTools`、`profile_image_url`、`description`、`tags`。新增键不需要迁移。
- 发布状态已经有载体：`access_grant` 表里一条 `user:*:read` 就是"所有人可读"。创建、更新、改授权和导入共五处都经过 `filter_allowed_access_grants(..., 'sharing.public_models')`（`routers/models.py:309-315`、`:832-838`、`:912-918`，导入在 `:482-488` 和 `:526-532`），没有该权限的非管理员会被剥掉通配授权。
- 列表接口 `GET /api/v1/models/list` 已按读授权过滤（`routers/models.py:131-211`）。没有数据库行的大模型只有管理员可见（`utils/models.py:536-545`），所以员工能选哪些大模型，仍由管理员给它建行并授权决定。
- 各绑定项的生效方式不同：
  - Skill（原生）和知识库由后端合并（`utils/middleware.py:2733-2737`、`utils/tools.py:483-499`）。
  - 工具、默认功能只是前端预选（`src/lib/components/chat/Chat.svelte:1041-1120`）。无浏览器的运行由 `_resolve_model_defaults` 在服务端补上（`utils/automations.py:308-336`）。
- 带模型参数的链接已能预选：`/?models=<id>`（`Chat.svelte:2087-2110`）。
- 工作空间的页签和守卫在 `src/routes/(app)/workspace/+layout.svelte:81-181`，权限键 `workspace.models`、`workspace.knowledge`、`workspace.skills`、`workspace.tools`，默认全关（`config.py:1747-1765`）。
- 界面文案的键是英文原文，中文值在 `src/lib/i18n/locales/zh-CN/translation.json`。`Models` 一个键同时用于工作空间页签和管理员的大模型设置。

### 两套 Skill

- **原生 Skill**：`skill` 表，`id` 为身份，`name` 另有唯一约束，带 `user_id` 和授权（`models/skills.py:23-32`）。非管理员创建需要 `workspace.skills`，公开需要 `sharing.public_skills`（`routers/skills.py:158-165`、`:188-194`）。运行时由 WebUI 把正文或清单写进系统消息（`middleware.py:2775-2803`）。
- **上传 Skill**：`ocu_skill` 表，主键是 `name`，`created_by` 只是记录（`models/ocu_skills.py:20-33`）。
  - 只有管理员能上传、删除、改显示名（`routers/ocu_skills.py:213-284`）。
  - 首次上传自动写入 `user:*:read`（`models/ocu_skills.py:190-198`）。同名再传是原地替换，不核对原上传者。
  - 没有面向用户的下载接口；ZIP 字节只经内部密钥接口给 OCU（`routers/ocu_skills.py:203-210`）。
- 名字在 OCU 里也是身份：缓存目录 `SKILLS_CACHE_DIR/{name}` 全局共享，沙箱里挂到 `/mnt/skills/user/{name}`（`computer-use-server/skill_manager.py:415`、`:733-758`）。
- 挂载集合在创建沙箱时按当时的用户邮箱固定（`computer-use-server/docker_manager.py:1314-1319`），之后不变。
- 用户在输入框用 `/` 点名上传 Skill 时，OCU filter 把标记改写成名字，并在系统消息末尾追加一句"先阅读它的 `SKILL.md`"（`openwebui/functions/computer_link_filter.py:124`、`:527-533`）。filter 的 `inlet` 拿得到 `__model__`（`:451-456`）。

### 委派、暂停与事件

- 上游的 `delegate_task` 为每次委派新建一条子聊天，子聊天的 `meta` 带 `internal`、`type: 'subagent'`、`parent_chat_id`（`utils/subagents.py:378-436`），再在服务端跑完整条对话链路（`:448-487`）。
- 同一次回复里的多个 `delegate_task` 用 `asyncio.gather` 并行，其余工具串行（`middleware.py:5711-5724`）。并行与否取决于模型是否一次发出多个调用。
- 子运行带 `request.state.internal`。它关掉通知和完成事件，移除改写记忆的工具，并禁止再委派和设定时器（`utils/tools.py:649-653`、`:766-769`；`tools/builtin.py:1708-1709`）。
- 子运行会把父聊天的系统提示词（含父智能体的人设）拼在自己前面（`subagents.py:452-465`）。
- 暂停是落库的，不依赖浏览器：
  - `ask_user` 调用先被暂存成 `pending`，运行随即返回（`middleware.py:5582-5598`、`utils/ask_user.py:88-149`）。
  - `pause_for_tool_approval` 把恢复所需的上下文写进消息的 `meta`（`middleware.py:3438-3472`）。
  - 恢复走 HTTP：`POST /api/v1/chats/{id}/messages/{message_id}/resolve`，只允许聊天所有者或管理员（`main.py:1866-1879`、`utils/tool_approval.py:20-36`）。批准后由 `drain_approved_tool_calls` 执行被批准的调用（`middleware.py:3238-3435`）。
- 事件发到 `user:{id}` 房间，同时把正文、状态、文件等写进对应消息（`socket/main.py:1057-1135`）。子聊天的事件带 `internal: true` 和子聊天的 `chat_id`。
- 前端只处理当前聊天的事件，其余直接丢弃（`Chat.svelte:1234`、`:1432-1435`）。没有任何代码订阅子聊天。
- 子聊天从列表和搜索里隐藏（`models/chats.py` 各列表查询按 `meta.internal` 过滤），但所有者拿着 id 能用 `GET /api/v1/chats/{id}` 读到完整记录（`routers/chats.py:1323-1343`）。这个接口会把进行中的流式内容叠加进返回值，但只认注册过任务的聊天；子聊天是内联执行的（`main.py:1820-1822`），它登记的任务 id 和流式快照用的键对不上，所以运行期间只读得到占位消息和状态行。删除父聊天会级联停止并删除子聊天（`routers/chats.py:1596-1603`）。
- 前台委派在界面上只有一行 `Sub-agent: "任务…"`，结束后变成结果文本（`src/lib/components/chat/Messages/structuredOutput.ts:236-249`）。
- 无浏览器运行已有先例：`execute_automation` 自己建聊天，用 `session_id = automation:{id}` 调同一条链路，不带 `internal`（`utils/automations.py:490-652`）。带 `automation_id` 的运行强制 `tool_approval_mode = 'full'`（`main.py:1231-1241`）。

## Design

### 0. 三条总原则

- **不新造"智能体"实体。** 智能体就是 `model` 表里 `base_model_id` 非空的行；团队是 `meta.team.members` 非空的智能体，它自己就是团队领导。发布就是一条 `user:*:read` 授权。
- **一次运行只有一种。** 网页对话、成员任务、对外任务在服务端都是"某个智能体在一条聊天上跑完整条对话链路"。三者共用一个运行内核（第 5 节），所以知识库、工具、沙箱和委派对三者同样生效。
- **新代码进新模块。** 分叉后可以改继承来的文件，但超过 800 行的文件不能变长（`scripts/lint-scoped.sh`）。每个工作包改完后，这些文件的行数不能超过基线（v0.11.3）时的行数，做法见"会碰到的超限文件"。

### 1. 用词、入口与权限

- 新增界面文案键（英文键，中文值）：`Agents` 智能体、`Agent Center` 智能体中心、`Agent Team` 智能体团队、`Team Leader` 团队领导、`Members` 成员、`LLM` 大模型、`Skill Center` 技能中心、`Summon` 召唤、`Publish` 发布。WP1 只改两处入口：工作空间页签和对话选择器；智能体编辑页的用词随 WP2 拆分编辑页时改（Ledger 21）。管理员的大模型设置页继续用 `Models`。键由 `npm run i18n:parse` 生成，中文值随后补进 `zh-CN/translation.json`。
- 工作空间页签改为：智能体、技能、知识库、提示词、工具。提示词和工具两页不动。
- 对话选择器仍是一个列表，智能体和团队各带一个类别标记，大模型不带（Ledger 22）；筛选项里加大模型、智能体、团队三类，团队一项只在列表里有团队时出现。类别由 `preset` 标志和 `meta.team` 算出，逻辑放在新模块 `src/lib/utils/agent-kind.ts`。
- 权限只改部署配置，不改代码默认值，也不写数据库（Ledger 23）。OCU 部署 overlay 给 WebUI 服务设九个环境变量，重启后生效；库里已存有默认权限记录时环境变量不起作用，管理员改在"用户 → 分组 → 默认权限"里设置，先开分享再开公开分享。九项如下：

| 权限键                                                                       | 值         | 作用                                             |
| ---------------------------------------------------------------------------- | ---------- | ------------------------------------------------ |
| `workspace.models`、`workspace.knowledge`、`workspace.skills`                | 开         | 员工能创建智能体、知识库、Skill                  |
| `sharing.models`、`sharing.knowledge`、`sharing.skills`                      | 开         | 可见性对话框只在分享和公开分享都开时才给出"公开" |
| `sharing.public_models`、`sharing.public_knowledge`、`sharing.public_skills` | 开         | 员工能发布                                       |
| `workspace.tools`                                                            | 关（不变） | 工具只有管理员能创建                             |

- 开了三项 `sharing.*` 的副作用（Ledger 24）：知识库可以分享给指定的人或分组；智能体和 Skill 在 WP2、WP3 换成发布开关之前也可以。
- "只有发布一种"只体现在界面上：员工在智能体编辑页和技能中心只看到"发布"一个开关；管理员另外保留现有的授权对话框，可以按人或分组收窄。`access_grants.allow_users` 和 `allow_groups` 不动，因为同一个过滤函数还管着知识库、提示词、笔记、频道、日历等十个路由模块的分享（`utils/access_control/__init__.py:274-297`），关掉会连带取消它们"分享给指定的人"。
- 已有的按人或分组授权的数据保留并继续生效。

### 2. 智能体与智能体中心

- `meta` 新增三个键，都不需要迁移：
  - `ocuSkills: string[]`：绑定的上传 Skill 名字。
  - `team: { members: string[] }`：成员的智能体 id。
  - `knowledgeMode: 'bundled' | 'user'`：缺省为 `bundled`。
- **智能体中心**是 `/workspace/models` 的新页面：卡片显示头像、名称、简介、作者、类别，团队卡片另显示成员头像。两个页签："全部"（我能读到的已发布智能体）和"我的"。数据来自现有的 `GET /api/v1/models/list`，不加后端接口。
- **召唤**跳转到 `/?models=<id>`。
- **发布规则**放在新模块 `backend/open_webui/utils/agent_publish.py`，由 `routers/models.py` 里现有的五处授权过滤调用：创建、更新、改授权各一处，导入两处（漏掉导入就能绕过发布规则）。导入的更新分支只在载荷带授权时才过滤（`routers/models.py:480-488`），不带授权的导入会保留原有的通配授权；发布规则在这条分支上要挪到条件之外，只要结果带通配授权就校验。每处的多行调用换成对这个模块的一次调用，文件净减行。带通配读授权保存时校验：
  - `meta.ocuSkills` 和 `meta.skillIds` 里的每个 Skill 都已发布；
  - `meta.team.members` 里的每个智能体都已发布，且不含自己；
  - `knowledgeMode` 为 `bundled` 时，`meta.knowledge` 里的每个知识库都是所有人可读。
  - 不满足时返回 400，并列出未发布的依赖。发布对话框据此列出它们，属于本人的可以一并发布。
- **绑定的上传 Skill 怎么生效**：OCU filter 从 `__model__` 读 `meta.ocuSkills`，对出现在本次 `<available_skills>` 里的名字，走和 `/` 点名相同的路径追加一句"先阅读它的 `SKILL.md`"。使用者没权限或自己关掉的 Skill 不在清单里，自然被跳过。使用者仍可用 `/` 临时加别的。 上传 Skill 是建沙箱时按使用者挂载的，所以使用者没添加的绑定 Skill 用不上；召唤前的准备对话框会列出它们（第 4 节）。
- **工具**：创建者用现有的工具选择器从已有工具里选，不改。

### 3. Skill 与技能中心

名字继续全局唯一，`created_by` 升格为所有者。这样不需要迁移，OCU 的缓存目录和挂载路径也不用改。

- **上传**：有 `workspace.skills` 权限的用户都能上传。
  - 新名字：归上传者所有，默认只有本人可用。
  - 名字已存在：只有所有者或管理员能替换；其他人收到 409。
  - 保留名、ZIP 校验规则不变。
- **发布**：所有者或管理员调 `POST /api/v1/ocu/skills/{name}/publish`，写入或撤掉 `user:*:read`。
- **管理**：删除、改显示名的权限从"管理员"放宽到"所有者或管理员"。
- **可读范围**：`readable_skills` 在现有授权之外加上"本人拥有的"。能读到不等于启用，见下面"添加后才启用"。
- **下载**：新增 `GET /api/v1/ocu/skills/{name}/download`，能读到的用户都能下载 ZIP。原生 Skill 在前端用现有的 `GET /api/v1/skills/id/{id}` 拼成一个 `SKILL.md` 下载。
- **行为变化**：管理员新上传的 Skill 不再自动对所有人开放，要点一次发布。已有 Skill 的授权不动。管理员现有的"按人或分组收窄"对话框搬进技能中心，只有管理员看得到。
- **技能中心**是 `/workspace/skills` 的新页面，把两套 Skill 合成一个列表，每项带类别标记（说明型、脚本包）。页签"全部"和"我的"。创建有两种方式：在线编写（原生 Skill）和上传 ZIP。上传 Skill 的个人启用开关也放在这里。
- 设置里的两个"工作区 Skills"页签（管理员、个人）随之删除，功能并入技能中心。`SettingsModal.svelte` 因此变短。它的行数上限覆盖项保留到 WP10 加完"对外服务"页签，之后收紧到实际行数。覆盖项现在写的退出条件是"工作区 Skills 页签被移除"（`constraints.yaml:125`），WP3 一做完就触发，而这个文件在基线时是 1325 行，WP10 的新页签仍然需要它。所以 WP3 要改写覆盖项的理由和退出条件；owner 已于 2026-12-09 批准（Ledger 27）。
- **添加后才启用**（Ledger 20）。新表 `skill_user_install`：主键 `(user_id, skill_kind, skill_key)`，`skill_kind` 是 `native` 或 `uploaded`。
  - 管理员拥有的已发布 Skill 对所有人默认启用。
  - 员工拥有的已发布 Skill，别人要先在技能中心点"添加"才启用；添加后可以移除。自己的 Skill 始终可用。
  - 逐人"关掉"只有上传 Skill 需要，因为它们建沙箱时自动挂载；沿用现有的禁用表 `ocu_skill_user_disable`（`models/ocu_skills.py:36-40`）。原生 Skill 本来就是每次对话手动选或用 `$` 提到的，不选就不生效，所以不加禁用存储。
  - 上传 Skill 的可用条件变成：能读到，并且（所有者是管理员、是本人、或已添加），并且没有被本人禁用。给 OCU 的 `user-config` 接口按这个条件返回。
  - 原生 Skill 有两个列表：功能菜单里的选择列表（`MessageInput/IntegrationsMenu.svelte:143-194`）和 `$` 提及列表（`MessageInput/Commands/Skills.svelte:29`）。两个都改为只列出本人的、管理员拥有的已发布的、本人已添加的，数据来自下面的新路由。只改一个的话，没添加的 Skill 仍然能被提到并整段注入。
  - 这只是列表规则，不是访问控制：已发布的 Skill 本来就人人可读，知道 id 的人仍能让 `view_skill` 读到它（`tools/builtin.py:3482-3529`）。后端只处理本次请求里被选中、被智能体绑定或被提到的 Skill（`utils/middleware.py:2731-2737`），不会把能读到的全部交给大模型。智能体绑定的原生 Skill 由后端注入，不受使用者是否添加影响。
  - 添加和移除走新路由模块 `backend/open_webui/routers/skill_center.py`（`/api/v1/skill-center`），它同时提供合并后的列表，每项带类别、所有者、是否已发布、是否已添加；上传 Skill 另带是否被本人关掉。
- 生效时机不变：上传、发布、启用的改动在下一个新建的沙箱生效。
- `docs/uploaded-skills.md` 按新流程重写。

### 4. 知识库：随附或自配

- 新表 `agent_knowledge_config`：主键 `(user_id, agent_id)`，列 `knowledge`（JSON，与 `meta.knowledge` 同形）、`updated_at`。
- 新路由模块 `backend/open_webui/routers/agents.py`，挂在 `/api/v1/agents`：
  - `GET /{id}/knowledge`、`PUT /{id}/knowledge`：读写当前用户给这个智能体配的知识库。保存时逐项校验本人有读权限。
- 运行时由新模块 `backend/open_webui/utils/agent_knowledge.py` 决定本次生效的知识库：`knowledgeMode` 为 `user` 时用当前用户的配置，没配就是空；否则用 `meta.knowledge`。它在请求进入知识库处理之前改写本次请求的模型副本，后面的两条知识库路径都不用改。
- 界面：在智能体中心召唤一个智能体或团队时，如果有需要本人先做的事，先弹出一个准备对话框：为要求自配的智能体或成员选择知识库；把它绑定的、本人尚未添加的上传 Skill 添加到自己的技能中心。对话选择器里这样的项带"需准备"标记，点标记打开同一个对话框。
- 随附模式的知识库在发布时必须是所有人可读（第 2 节的发布规则）。

### 5. 运行内核

仓库里已有三处各自"建聊天、造请求、调对话链路"的代码：自动化、委派、定时器。再加成员任务和对外任务就是第五处。

- 新模块 `backend/open_webui/utils/agent_runs.py`，提供一个入口：给定用户、智能体、输入和聊天元数据，建聊天并起运行。它负责：
  - 插入聊天和占位消息；
  - 在服务端解析智能体的默认工具和功能（现在的 `_resolve_model_defaults`）；
  - 造内部请求并签发本次运行用的令牌；
  - 调 `CHAT_COMPLETION_HANDLER`。
- 等不等结果分两种，沿用现状（`main.py:1820-1829`）：
  - 成员运行在这次调用里执行完，内核回读结果交给团队领导。
  - 自动化和对外任务注册成后台任务后立即返回聊天 id；状态从聊天记录和任务注册表读。
- 内联执行的运行现在读不到进行中的内容。流式快照按本次运行的 `task_id` 存（`middleware.py:4261`），而委派登记在子聊天下的任务用的是另一个随机 id（`utils/subagents.py:666`），按聊天 id 查不到快照。内核提供一个函数：用本次运行自己的 `task_id` 把它登记到这条聊天下，再等它结束；`main.py:1821` 那一行改为调用它。登记后 `GET /api/v1/chats/{成员聊天 id}` 能叠加进行中的内容，停止也能落到单个成员上。
  - 这一行管着所有内联运行，所以上游的委派子聊天也会多一次登记，并同样变得可读。
  - 内核发起的请求必须是流式的（`stream: true`），否则没有快照。
- `utils/automations.py` 和 `utils/subagents.py` 里对应的代码改为调用它，除上面一条外行为不变。这两个文件上游没有测试，先补刻画现状的测试再动。定时器的形状不同（往父聊天里写消息），不动。
- 内核区分两个互相独立的标记：
  - **无浏览器**：`session_id` 是合成值。需要浏览器配合的功能（浏览器端代码解释器等）不可用，和自动化一致。
  - **成员运行**：`request.state.internal` 为真。只有它会关掉委派。对外任务是无浏览器但不是成员运行，所以对外调用一个团队时，团队领导照常能派发。

### 6. 智能体团队：任务列表与并行派发

团队领导只多一个工具 `dispatch_tasks`，任务列表就是这次调用的参数。

- **参数**：`tasks: [{ id, member, task, context?, depends_on?: [id] }]`。`member` 的取值限定为本团队成员的 id；工具说明里列出每个成员的名称和简介，团队领导据此分工，不需要往系统提示词里注入名单。
- **注入条件**：当前智能体的 `meta.team.members` 非空，且本次不是成员运行、不是直连模型。逻辑在新模块 `backend/open_webui/utils/agent_teams.py`，`utils/tools.py` 只加调用。普通智能体和主智能体拿不到它。
- **确认**：`dispatch_tasks` 调用默认先暂停，和 `ask_user` 走同一个暂存点，不受全局"工具审批"开关影响。
  - 前端在审批模式切到全部自动批准时，会自动批准最近一条待处理的调用，只排除了 `ask_user`（`Chat.svelte:477-511`）。`:490` 的排除条件就地加上 `dispatch_tasks`，否则那个开关会绕过任务列表确认。
  - 确认：现有的 `resolve` 接口，`action: 'approve'`。
  - 提修改意见：`action: 'reject'` 加一个新的可选字段 `feedback`。团队领导收到意见后给出新的任务列表，再次等待确认。用户和团队领导就这样来回讨论，直到确认。
  - 每一份任务列表确认一次。团队领导看完结果后想追加任务，就是一份新列表。
- **确认开关**：默认开。关掉后 `dispatch_tasks` 不暂停，直接执行。
  - 它是每次请求带的参数 `params.task_confirm`，和现有的 `tool_approval_mode` 走同一条路径：`main.py:1263-1273` 的参数白名单加这一个键，暂停时它随其他参数一起存进消息（`middleware.py:3476`），恢复后仍然有效。暂存函数现在拿不到请求参数，`middleware.py:5582` 的调用要多传一个 `metadata`。这一行已有 119 个字符，上限是 120，直接加参数会被格式化成三行。做法是把函数改名为 `stage_pending_tool_calls`（它不再只管 `ask_user`），并把接收返回值的两个局部变量改短；改名都发生在原有的行上，文件不增行。
  - 网页上是输入框功能菜单里的一个开关"开工前确认任务列表"，选中团队时才显示。状态记在用户设置里，关掉后一直保持到再打开。
- **执行**：确认后工具按依赖关系分批，同一批用 `asyncio.gather` 并行，并收集各任务的异常而不是向外抛，这样停掉或失败一个成员不会取消同批的其他成员。并行由工具保证，不再取决于模型是否一次发出多个调用。
  - 每个任务是一次成员运行（第 5 节），用成员自己的智能体 id。成员的提示词、大模型、知识库因此来自它自己的定义。
  - 成员的系统消息只有一段固定的成员说明，不再拼团队领导的系统提示词。
  - 工具、功能开关、终端沿用团队领导本次请求的。
  - 被依赖任务的结果摘要附在后续任务的输入里。前置任务失败时，后续任务标为跳过。
  - 并发上限、单个成员的最大轮数和输出长度沿用现有的 `subagents.max_concurrent`、`max_iterations`、`max_output`。
- **返回**：每个任务的 id、成员、状态、结果摘要或错误，以及成员聊天的 id。团队领导据此汇总。
- **成员聊天的元数据**：`{ internal: true, type: 'team_member', parent_chat_id, parent_message_id, call_id, task_id, member_id }`。
- **成员运行的三处收紧**：
  - 工具审批模式强制为 `full`，和自动化一样（`main.py:1234` 的条件加上成员运行）。
  - 成员拿不到 `ask_user`。现在子运行里调用它会让运行直接结束且没有输出。
  - 成员不能再派发，也拿不到上游的 `delegate_task` 和定时器（现有行为）。
- **状态读取**：`GET /api/v1/agents/teams/runs/{chat_id}` 返回这条聊天下所有成员聊天及其任务、成员和状态，只允许聊天所有者。

### 7. 智能体团队：界面

- **任务列表卡片**：`dispatch_tasks` 的调用不再显示成普通的工具调用行，改由新组件 `TaskListCard.svelte` 渲染。
  - 待确认：列出每个任务和负责成员，底部是"确认"和"提修改意见"。
  - 执行中和完成后：每行显示成员头像、名字、任务、状态和耗时。
- **成员过程**：点任务行打开新组件 `MemberRunPanel.svelte`，用共享聊天页那套只读消息渲染（`src/routes/s/[id]/+page.svelte:13`、`:208`）显示成员聊天。运行中实时更新，结束后就是完整记录。
- **数据**：新 store `src/lib/stores/team-runs.ts`，按团队领导的聊天 id 分组（沿用 `chatRequestQueues` 的写法）。
  - 有任务在运行时，每秒读一次 `GET /api/v1/agents/teams/runs/{chat_id}`，更新各行状态。
  - 成员面板打开时，每秒读一次 `GET /api/v1/chats/{成员聊天 id}`。这个接口会把进行中的流式内容叠加进返回值（`routers/chats.py:1338`），所以能看到成员正在输出的文字和正在调用的工具。
  - 不走 socket 事件。把事件变成消息状态的逻辑在 `Chat.svelte:2793-2904`，在 store 里再写一份就是重复实现，抽出来共用又要动这个文件最核心的一段。
  - 实时内容依赖第 5 节的成员运行注册；没有它，轮询到的只有占位消息。
- **团队编辑**：智能体编辑页多一个"成员"区，从我能读到的智能体里选，不能选自己。
- **停止**：现有的停止按钮停掉团队领导的任务，成员任务随之取消。

### 8. 成员共用团队领导的工作区

现状是每条聊天一个沙箱，成员聊天会得到自己的沙箱，看不到团队领导的文件。

- 新模块 `backend/open_webui/utils/ocu_workspace_scope.py` 提供唯一的解析函数：聊天的 `meta.type` 是 `team_member` 时返回它的 `parent_chat_id`，否则返回自己的 id。它只读数据库里的聊天行，不接受请求里传来的值。成员聊天和父聊天由同一个用户所有，所以现有的 `Chats.is_chat_owner` 判断对解析后的 id 照常成立。
- 要改的调用点（`[ocu]` 是 OCU 仓库的任务）：

| 位置                                                                                   | 现在用的值                | 改成                                                                                                           |
| -------------------------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `[ocu]` `openwebui/tools/computer_use_tools.py:719-732` `_prepare_tool_call`           | `__metadata__['chat_id']` | 得出两个 id。工作区 id（解析后的）用于请求头、文件同步的目标和图片快照；聊天自己的 id 只用于读本聊天的消息图片 |
| `[ocu]` `computer_use_tools.py:97-124` 网关令牌的所有者判断                            | 同上                      | 解析后的 id                                                                                                    |
| `[ocu]` `openwebui/functions/computer_link_filter.py:459` `inlet`，`:550-579` `outlet` | 同上                      | 解析后的 id。系统提示词、文件链接前缀、消息下的预览和打包按钮都指向团队领导的工作区                            |
| `backend/open_webui/utils/ocu_image_workspace.py:135` `save_generated_images`          | 调用方传入的聊天 id       | 在本模块内解析，`tools/builtin.py` 里的四处调用不动                                                            |

- `computer_use_tools.py:1218-1243` 读取聊天自己的消息图片，保持用成员聊天的 id。文件同步现在把同一个 id 既当同步目标又传给它（`:764`），所以要拆成上表第一行的两个 id。
- **并发**。OCU 不串行化同一沙箱里的命令（`computer-use-server/mcp_tools.py:498-562`），成员可以同时执行。已知要修的是 `sub_agent`；`mcp_tools.py` 里其他固定的共享路径没有逐个核对，留给 WP7 的 fixture：
  - `[ocu]` 任务文件 `/home/assistant/task_plan.md`（`mcp_tools.py:1110`）和起始标记 `/tmp/.sub_agent_start`（`:1206`）改成每次调用各自的路径，会话发现用本次调用的标记。
- **不修的两点**：
  - 两个成员同时改同一个文件会互相覆盖，靠团队领导分工避免。
  - 工具调用前后对输出目录做快照来报告"新图片"（`computer_use_tools.py:856`、`:874`）。成员并行时，一个成员可能把另一个成员刚生成的图片也报成自己的。图片本身在共用的工作区里，不会丢。

### 9. 对外任务服务

- **调用方**：新表 `external_caller`，列 `id`、`name`、`key_sha256`（唯一）、`user_id`、`agent_ids`（JSON）、`is_active`、`created_at`、`updated_at`、`last_used_at`。
  - 每个调用方对应一个专用用户：只建 `user` 行，不建密码行，所以不能登录网页（`models/users.py:276-310` 只写 `user` 表；密码登录要求有 `auth` 行，`models/auths.py:144-164`）。角色是 `user`。
  - 密钥形如 `ext-<随机串>`，只在创建和重置时显示一次，库里只存 SHA-256。前缀避开 `sk-`，不走现有的个人密钥路径，也不需要打开 `auth.enable_api_keys`。
  - 隔离沿用现有机制：对话归专用用户所有，工作区只认聊天所有者，所以调用方之间、调用方和员工之间互相看不到。
- **开放范围**：`agent_ids` 是这个调用方能调用的智能体和团队。只有已发布的才能加进去。专用用户能读到所有已发布的智能体，但对外路由只放行名单里的。 把一个智能体或团队加进名单时，它和成员绑定的上传 Skill 一并替专用用户添加。
- **知识库**：随附模式的直接可用。自配模式的由管理员替这个调用方配（写入专用用户的 `agent_knowledge_config`）。
- **认证**：新模块 `backend/open_webui/utils/external_auth.py`，从 `Authorization: Bearer` 取密钥，查哈希、查启用状态、更新 `last_used_at`。只有对外路由用它。
- **任务接口**：新路由模块 `backend/open_webui/routers/external_tasks.py`，挂在 `/api/v1/external`。任务 id 就是聊天 id，每个任务路由都校验聊天属于这个调用方的专用用户，否则 404。

| 接口                                                                                                                | 作用                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET /agents`                                                                                                       | 列出对本调用方开放的智能体和团队                                                                             |
| `POST /tasks`                                                                                                       | 提交任务：`agent_id`、`prompt`、可选的 `confirm`（默认 `false`）。建聊天并起运行，返回任务 id                |
| `GET /tasks/{id}`                                                                                                   | 状态（运行中、待确认、完成、失败、已停止）、待确认的任务列表、各成员任务的状态和最近动作、最终回答、文件清单 |
| `POST /tasks/{id}/confirm`                                                                                          | `call_id`、`action`（`approve` 或 `revise`）、`feedback`                                                     |
| `POST /tasks/{id}/messages`                                                                                         | 在同一条对话里继续追问                                                                                       |
| `POST /tasks/{id}/stop`                                                                                             | 停止                                                                                                         |
| `GET /tasks/{id}/members/{chat_id}`                                                                                 | 某个成员的完整记录                                                                                           |
| `POST /tasks/{id}/files/{path}`、`GET /tasks/{id}/files`、`GET /tasks/{id}/files/{path}`、`GET /tasks/{id}/archive` | 上传、列出、下载、打包下载工作区文件                                                                         |

- **运行**：走第 5 节的内核，是无浏览器运行，不是成员运行。聊天的 `meta` 记 `type: 'external_task'` 和调用方 id。运行令牌的有效期固定为 24 小时，是 `routers/external_tasks.py` 里的一个常量，不加环境变量；沙箱里的 Claude Code 用它回连 WebUI，1 小时不够长任务用。
- **确认**：`confirm` 调用和网页上 `resolve` 接口相同的两个函数（`resolve_tool_call_output`、`build_tool_approval_resume_payload`），不另写一套。对外任务默认不等确认（Ledger 26）：提交时不带 `confirm` 或带 `confirm: false`，任务路由把 `task_confirm` 置为关；带 `confirm: true` 才停下等确认。
- **进度**：调用方轮询 `GET /tasks/{id}`。不做服务端推送。
- **文件**：WebUI 校验归属后，用内部令牌转调 OCU 现有的四个接口（`computer-use-server/app.py:654-931`）。`utils/ocu_client.py` 已有列表和上传，补上下载和打包。调用方不直接访问 OCU，反向代理不用改。
- **沙箱**：每个任务一条聊天，首次工具调用时建它自己的沙箱；追问沿用同一个。追问时沙箱若已停止，任务接口先显式调用现有的 launch（`utils/ocu_client.py:80`），不依赖工具调用把它带起来。
- **管理员**：新路由模块 `backend/open_webui/routers/external_callers.py`（仅管理员），管理调用方、重置密钥、设置开放范围和自配知识库，并按调用方列出任务、查看任意任务的完整记录。界面是管理员设置里的新页签"对外服务"。

### 10. 命令行工具

- 一个只用 Python 标准库的单文件脚本 `agentctl.py`，和一页给编码智能体看的说明 `SKILL.md`，放在 `backend/open_webui/external_client/`，由对外路由提供下载。配置只有两个环境变量：服务地址和密钥。
- 命令：`agents`、`run <智能体> "<任务>" [--file 路径…] [--out 目录] [--confirm]`、`confirm`、`revise "<意见>"`、`watch`、`send`、`stop`、`files`。
- `run` 上传指定的本地文件，提交任务，然后持续输出进度，直到出现以下之一：
  - 完成：打印回答，把产出文件下载到 `--out`，退出码 0；
  - 待确认（只在加了 `--confirm` 时出现）：打印任务列表和确认命令，退出码 3；
  - 失败：退出码 1。
- `confirm` 和 `revise` 之后用 `watch` 接着看进度，行为与 `run` 的后半段相同。
- `SKILL.md` 说明默认一条命令跑到完成；用户想先看任务列表时才加 `--confirm`，这时编码智能体要把任务列表原样给用户看，用户同意后才执行 `confirm`。系统分辨不出确认来自用户还是工具自己，这一条只能靠说明约束。

## 会碰到的超限文件

这些文件超过 800 行，不能变长。默认不申请上限覆盖；某个工作包做不到不增行时，单独向 owner 申请。

| 文件                                                     | 行数              | 要做的改动                                                                                    | 不增行的做法                                                                                                                                          |
| -------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/open_webui/main.py`                             | 3043              | 注册四个新路由；成员和对外运行强制 `full` 审批模式；参数白名单加 `task_confirm`；成员运行注册 | WP1 先把 `:822-865` 的路由注册块搬到新模块，新路由在那里注册。搬走后文件比基线少约 40 行，其余几处小改动在这个余量内                                  |
| `backend/open_webui/utils/middleware.py`                 | 6400              | 暂存点同时处理 `dispatch_tasks`；知识库解析                                                   | 暂存逻辑在 `utils/ask_user.py`（149 行）里扩展，`:5582` 的调用多传一个参数，靠就地改名保持不增行（第 6 节）；知识库解析挂在请求取模型处，与相邻行合并 |
| `backend/open_webui/utils/tools.py`                      | 1789              | 注入 `dispatch_tasks`；成员运行去掉 `ask_user`                                                | 把 `:766-769` 的"内部运行工具过滤"搬进 `agent_teams.py`，腾出的行给注入调用                                                                           |
| `backend/open_webui/routers/models.py`                   | 988               | 发布规则                                                                                      | 五处多行调用各换成一次调用，净减行                                                                                                                    |
| `src/lib/components/workspace/Models/ModelEditor.svelte` | 1074              | 上传 Skill、成员、知识库模式、发布开关四个区                                                  | 先把 `:917-969` 的绑定区拆成新组件，再加新区                                                                                                          |
| `src/lib/components/chat/ModelSelector/Selector.svelte`  | 1363              | 类别筛选                                                                                      | 类别计算在 `agent-kind.ts`；筛选项、匹配和切换先抽到新模块 `ModelSelector/model-filter.ts`，`Selector.svelte` 改为调用                                |
| `src/lib/components/workspace/Models.svelte`             | 940               | 换成智能体中心                                                                                | 整个文件由若干新组件取代后删除                                                                                                                        |
| `src/lib/components/chat/SettingsModal.svelte`           | 1363（上限 1365） | 删两个 Skills 页签，加"对外服务"页签                                                          | 净减行；WP3 改写上限覆盖项的退出条件（owner 已批准，Ledger 27），WP10 之后收紧                                                                        |
| `src/lib/components/chat/Chat.svelte`                    | 4688（上限覆盖）  | 自动批准的排除条件加 `dispatch_tasks`                                                         | `:490` 就地改写，不增行                                                                                                                               |

`utils/subagents.py`（702 行）和 `utils/automations.py`（781 行）改为调用运行内核后变短。`tools/builtin.py` 和 `socket/main.py` 不需要改。

确认开关加在 `MessageInput/IntegrationsMenu.svelte`（652 行），类别标记加在 `ModelSelector/ModelItem.svelte`（328 行），都不超限。待确认的任务列表卡片渲染在消息里；`AskUserCard` 所在的 `MessageInput.svelte`（2733 行）不动。

## 数据迁移

本 plan 是 AGENTS.md 要求的"迁移所在 plan"。三个迁移都只加表，接在落地时的最新版本之后。

| 迁移                         | 内容                                                             | 所属工作包 |
| ---------------------------- | ---------------------------------------------------------------- | ---------- |
| `add_agent_knowledge_config` | 表 `agent_knowledge_config`，主键 `(user_id, agent_id)`          | WP4        |
| `add_external_caller`        | 表 `external_caller`，`key_sha256` 唯一                          | WP9        |
| `add_skill_user_install`     | 表 `skill_user_install`，主键 `(user_id, skill_kind, skill_key)` | WP3        |

智能体的新 `meta` 键、Skill 的归属（复用 `created_by`）、任务列表（工具调用参数加成员聊天的 `meta`）、确认开关（请求参数加用户设置）都不需要迁移。

## 随代码落地的规则和术语修订

本 plan 合入时只改了分叉相关的规则。下面这些跟着对应的工作包改，不提前改：

- `CONTEXT.md` 不变量"工作区只以 `chat_id` 为键"：补上成员聊天解析到团队领导聊天（WP7），并写决策记录。
- `CONTEXT.md` 的使用者、限界上下文和公共接口表：加入外部调用方、智能体平台上下文、`/api/v1/agents/*` 和 `/api/v1/external/*`（WP4、WP9）。
- `AGENTS.md` 的 Critical Paths：加入 `utils/external_auth.py`、`routers/external_tasks.py`、`routers/external_callers.py`（认证与隔离）、`utils/ocu_workspace_scope.py`（工作区授权）、`utils/agent_runs.py`（每次运行都经过）。
- `AGENTS.md` 的 Verification Matrix：每个工作包为自己的表面加行，命令必须是 Makefile 目标。
- `openspec/glossary.md`：新增智能体、主智能体、大模型、智能体团队、团队领导、成员、任务列表、调用方；修订"上传 skill"（不再只有管理员能上传）；现有条目里泛指的"Agent"改为"智能体"。

## 工作包与依赖

每个工作包先走 `stage-change-pipeline` 变成 OpenSpec change 和可实现的 issue，再逐个实现。`[ocu]` 的任务在本仓库跟踪。

| 工作包                | 内容                                                                                            | 依赖     |
| --------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| WP1 基础              | 文案键、工作空间页签、选择器类别、权限配置说明、`main.py` 路由注册块搬到新模块                  | —        |
| WP2 智能体中心        | 中心页、召唤、发布开关与发布规则、编辑页拆分                                                    | WP1      |
| WP3 Skill             | 员工上传与自管、发布、下载、技能中心与添加、智能体绑定上传 Skill（含 `[ocu]` filter）、文档重写 | WP2      |
| WP4 知识库模式        | 迁移、配置接口、运行时解析、召唤前的准备对话框                                                  | WP3      |
| WP5 运行内核          | 刻画测试、抽出 `agent_runs.py`、自动化和委派改为调用它、成员运行注册                            | WP1      |
| WP6 团队后端          | 成员名单、`dispatch_tasks`、确认与确认开关的参数、修改意见、按依赖并行、成员运行、状态接口      | WP4、WP5 |
| WP7 共用工作区        | 解析函数、`[ocu]` 工具和 filter 的调用点、`[ocu]` `sub_agent` 并发修复、不变量修订              | WP6      |
| WP8 团队界面          | 任务列表卡片、确认开关、自动批准的排除、成员过程面板、轮询 store、成员编辑区                    | WP6、WP7 |
| WP9 对外服务后端      | 迁移、调用方管理、认证、任务接口、文件转调                                                      | WP6      |
| WP10 命令行与管理界面 | `agentctl.py`、`SKILL.md`、管理员页签                                                           | WP9      |

WP1 到 WP4 依次进行：它们先后改同一个编辑页，后一个用到前一个建的表和路由。WP5 只依赖 WP1（它要在 `main.py` 里加一行引用，得等注册块搬走腾出行数），可以和 WP2 到 WP4 并行。WP9 经 WP6 间接依赖 WP3 和 WP4。

## Success Criteria

- 员工能创建智能体，绑定工具、两种 Skill 和知识库，发布后其他员工在智能体中心看到并召唤。
- 发布一个依赖未发布 Skill、成员或私有随附知识库的智能体会被拒绝，并指出缺什么。
- 员工能上传 ZIP Skill、替换和删除自己的、发布、下载别人已发布的；别人不能用同名上传覆盖它。
- 员工发布的 Skill 不会出现在别人的可用清单和菜单里，直到对方在技能中心添加；管理员发布的对所有人直接可用，带脚本的各人可以关掉。
- 对话选择器里大模型、智能体、智能体团队三类都能选，智能体和团队带类别标记；选大模型时行为和现在一样。
- 自配知识库的智能体：两个用户各配各的，互不影响；没配的用户得到的是没有知识库的回答，并被提示去配置。
- 团队领导提出任务列表后停下等确认；提修改意见后给出新列表；确认后同一批任务并行开始。
- 关掉确认开关后，团队领导提出任务列表就直接开工，卡片照常显示列表和进度。
- 成员用自己的提示词和知识库，用团队领导的工具，在团队领导的沙箱里读写同一份工作区文件。
- 用户在任务列表里同时看到每个成员的状态，点开能看到实时过程，结束后能看到完整记录。
- 普通智能体、主智能体和成员都拿不到 `dispatch_tasks`。
- 外部调用方用密钥只能列出和调用对它开放的智能体与团队；调用团队时任务列表、并行、知识库、沙箱全部生效。
- 一个调用方读不到另一个调用方或任何员工的任务、文件和记录；员工在网页里也看不到外部任务。
- 管理员能按调用方看到外部任务的清单，并打开任意一条的完整记录。
- `agentctl run` 默认一条命令走完：上传文件、提交、团队不停下等确认、跑到完成、产出文件落到本地目录。
- 加 `--confirm` 时，遇到任务列表退出码 3，确认后 `watch` 到完成。

## Verification

- 后端：每个新模块配测试文件，先红后绿。授权测试覆盖 401、403、404：发布规则、Skill 所有者规则、知识库配置的读权限、任务归属、调用方隔离、未开放的智能体、管理员的调用记录接口。
- 后端另外覆盖五条规则：对已发布的智能体做不带授权的导入、改掉它的 Skill 或成员时，发布规则照样校验；原生 Skill 的可用列表不含别人发布而本人未添加的；员工发布的上传 Skill 在对方添加前不出现在给 OCU 的 `user-config` 返回里，添加后出现；`confirm: false` 的对外任务不暂停；成员运行期间读成员聊天能拿到进行中的内容。
- 运行内核（WP5）：先给 `execute_automation` 和 `delegate` 补刻画现状的测试，抽取后同一批测试仍然通过。
- 迁移：`make db-verify`。
- 接口：`make smoke` 增加智能体、Skill 所有者、对外任务的 hurl 用例。
- 界面：`make verify-ui` 覆盖工作空间页签、智能体中心和技能中心；`make verify-ui-ocu` 覆盖选择器的三种类别（基线那一轮没有大模型）、任务列表确认、关掉确认开关后直接开工、全部自动批准模式下任务列表仍等确认、成员面板和共用工作区。团队流程需要假大模型发出 `dispatch_tasks` 调用；仓库已有 `scripts/ocu_stub_model.py`，WP6 的 fixture 先核对它能否做到，不能就扩展它。
- 命令行：WP10 新增 Makefile 目标，对着测试桩跑 `agentctl` 的每个命令、三种退出码和 `--confirm`。
- OCU：`[ocu]` 任务在 OCU 仓库各自的测试里验证；`make smoke-proxy` 验证对外接口经反向代理可达。
- 不能在测试桩上证明的，留作部署后的验收证据：真实大模型下的并行效果、沙箱里 Claude Code 用运行令牌完成长任务、真实 Claude Code 或 Codex 驱动 `agentctl`。

## Risks

- **运行内核的抽取动的是没有测试的继承代码。** 自动化和委派现在都能用，抽错了两者一起坏。靠先补刻画测试控制。
- **成员是引用。** 成员被作者改动、取消发布或删除后，引用它的团队行为跟着变；派发到不存在的成员时，该任务报错，其余照常。
- **Skill 名字全局唯一，先到先得。** 员工可以占用一个好名字。20 人的受信环境里接受这一点，换来不需要迁移、不改 OCU 的目录结构。
- **管理员上传 Skill 的默认行为变了。** 以前上传即全员可用，以后要点一次发布。
- **专用用户读得到所有已发布的智能体。** 开放名单只在对外路由上把关。沙箱里的代码拿着运行令牌经 Messages 入口可以直接调用名单外的已发布智能体。沙箱到 WebUI 的入口只放行 Messages 的两个路径（`deploy/proxy/messages-ingress.conf:22-25`），经它不能创建或发布东西；如果部署的网络让沙箱能绕过这个入口直接访问 WebUI，沙箱里的代码就能以专用用户的身份做普通员工能做的一切，包括发布智能体和 Skill。用户已说明调用方是受信团队，不做加固（Ledger 16）。
- **轮询。** 成员过程、任务状态和对外任务的进度都靠轮询，最多晚一个间隔；同时打开的面板和任务越多，请求量越大。20 人规模下可接受。
- **"管理员添加的"按所有者当前的角色判断。** 管理员被降为普通用户后，他上传的 Skill 会从默认启用变成需要添加，已依赖它的人在新沙箱里会发现它不见了。
- **绑定了上传 Skill 的智能体，使用者没添加就少一项能力。** 上传 Skill 在建沙箱时按使用者挂载，对话开始后再添加对这条对话无效。靠召唤前的提示和选择器上的标记提醒，不强制。
- **并行成员的资源占用。** 多个成员同时在一个沙箱里跑命令，受 `subagents.max_concurrent` 和沙箱的内存、CPU 上限约束。

## Assumptions

- `subagents.enable` 保持关闭。打开它会让所有智能体拿到上游的 `delegate_task` 和定时器，与 Ledger 12 冲突。本 plan 不删除这两个工具。
- 员工能选哪些大模型仍由管理员逐个建行授权，本 plan 不改。
- 外部调用方经现有反向代理访问 WebUI；`location /` 已转发 `Authorization` 头（`deploy/proxy/nginx.conf.in:157-165`）。
- 待 fixture 阶段核对的五点：
  - `GET /api/v1/models/list` 返回的作者信息够不够智能体中心的卡片用；不够就在 `routers/agents.py` 里加一个列表接口。
  - 共享聊天页的只读消息渲染能否直接用于成员面板并接受增量更新。
  - `scripts/ocu_stub_model.py` 能否按脚本发出指定的工具调用。
  - 待确认的任务列表卡片能否只在消息里渲染，不经过 `MessageInput.svelte`。
  - 运行时读取智能体知识库的各条路径（检索和内置知识库工具）能否在一处换成使用者自配的知识库；本 plan 没有逐条核对。
- 沙箱停止后工具调用是否会把它启动，规格和代码看起来不一致：`openspec/specs/ocu-lifecycle/spec.md:57-64` 和 `CONTEXT.md` 要求返回"工作区已停止"，兄弟检出里的 `_get_or_create_container` 会走启动流程（`computer-use-server/docker_manager.py:1162-1183`、`:1936-1993`）。第 9 节因此让任务接口在追问前显式调用 launch，两种行为下都成立。这处出入本身不在本 plan 内处理。
- OCU 的行号取自兄弟检出 `c82bc77d`（2026-12-08）；`constraints.yaml` 给 CI 固定的是 `a857dfcc`。fixture 阶段按固定版本重新核对。
- `constraints.yaml` 的 `rehabilitation.broad_refactor_allowed: false` 没有脚本读取，属评审约定。WP5 的抽取是本 plan 点名的重构，不属于它禁止的大范围重构。

## Decision Ledger（2026-12-08，用户在对话中逐条确认）

标"更正"的是用户推翻了之前的说法或我的理解。

1. 不新造实体，智能体就是工作空间的自定义模型；以工作空间为基础做大改造。
2. 用词：智能体、智能体团队、团队领导、成员、大模型。更正：先后弃用了"专家""主理人"，自定义模型不再叫"模型"。
3. 主智能体就是现在的默认对话界面，用户可以给它切换大模型。更正：用户一度说不再直接选大模型，随后改回"这一点不变"。
4. 对话选择器同时列出大模型、智能体和智能体团队。
5. 管理员和所有员工都能创建智能体、团队、知识库和 Skill。工具只有管理员能创建，员工从已有的里面选。
6. 智能体绑定的 Skill 和工具由创建者在创建时配置，是默认值，使用者对话时可以临时加别的。
7. 分享只有一种：发布，所有用户可见。
8. 智能体中心列出已发布的智能体和团队，点"召唤"开新对话。
9. 员工可以创建和上传自己的 Skill 并自行管理，发布到技能中心后别人可以直接使用或下载。两种 Skill 在界面上合并。用户接受带脚本 Skill 的风险，不设审核。更正：2026-11-07 的上传 Skill 方案把"普通用户上传"列为不做。
10. 发布规则：发布智能体或团队时，它用到的 Skill 和成员必须已发布。
11. 知识库：发布时创建者二选一，随智能体提供，或要求使用者自行配置。使用者配一次后记住；团队里要求自配的成员由使用者逐个配。
12. 团队：成员是对已有智能体的引用，不是副本。成员的提示词和知识库只在成员自己的定义里配。成员的工具沿用团队领导的。成员共用团队领导的沙箱和工作区文件。只有团队领导能委派；普通智能体和主智能体拿不到委派和定时器。
13. 任务列表要做。团队领导先提出，用户可以和它讨论、修改，默认必须确认后才开工（开关见 19）。
14. 不做：成员向团队领导提交计划的审批、成员之间直接发消息、团队套团队。
15. 成员过程直接做完整版，不分期：同时看到每个成员的名字、头像、任务和状态；实时看到逐步过程；完成后看结果并能点开完整记录。
16. 对外服务面向公司内网其他受信团队，不是员工。更正：我曾理解为员工用个人密钥从外部工具调用，已废弃。哪些智能体、团队和知识库对外开放由管理员统一配置；每个调用方一把密钥；外部调用在独立空间里运行，与员工隔离，调用方之间也隔离；知识库只用管理员配好的；管理员能看调用记录。不做用量统计、限额和网络加固。
17. 调用方式是任务接口加命令行工具。更正：用户否决了 MCP，理由是占用调用方上下文。外部调用时知识库、工具、沙箱和团队委派必须全部生效。任务列表由外部用户通过他们的工具确认（后被 19 补充：可以关掉确认）。
18. 项目与上游彻底分叉，不再同步，可以大改 Open WebUI 和 OCU。
19. 任务列表默认需要确认，但提供一个可以关掉的开关：用户提完需求就离线时，团队不必等确认。更正：此前写的是每次都等确认，对外任务不提供免确认。
20. 已发布的 Skill 不对所有人默认启用。员工发布的 Skill，其他人要先添加到自己的技能中心才能启用；管理员添加的 Skill 才默认启用。更正：此前的设计是发布即对所有人启用。

2026-12-09 追加（WP1 压测时用户拍板，细节见 `openspec/changes/archive/2026-12-09-webui-agent-platform-foundation/design.md` 的 Decisions）：

21. WP1 的用词只改入口：工作空间页签和对话选择器。智能体编辑页的用词移到 WP2。十个工作包全部完成后才部署生产，中间的半改名状态可以接受。
22. 选择器的类别标记只加在智能体和团队上，大模型不加；筛选项三类都有，团队一项只在列表里有团队时出现。更正：此前写的是三类各带标记。
23. 员工权限一共开九项：模型、知识库、Skill 各自的工作空间访问、分享、公开分享。靠部署 overlay 的环境变量在重启时打开，文档写明检查办法和管理面板里的兜底做法。更正：此前写的是六项、由管理员在面板里设置；评审发现不开 `sharing.*` 时界面不给"公开"。
24. 接受 23 的副作用：员工可以把知识库分享给指定的人或分组，智能体和 Skill 在 WP2、WP3 换掉对话框之前也可以。
25. 术语表在 WP1 一次加全八个词；"上传 skill"词条留到 WP3 改。团队这一类别在 WP1 就做。

2026-12-09 用户另外答复的三条：

26. 对外任务默认免确认。更正：Ledger 19 让对外任务和网页一样默认等确认。调用方想先看任务列表时自己要求确认（`confirm: true`、`--confirm`）；用户随后确认保留这条主动确认的路径。
27. 批准 WP3 改写 `SettingsModal.svelte` 行数上限覆盖项的理由和退出条件。
28. 内网实例是镜像部署。核对结果：`[ocu]` `deploy/up.sh` 用导入的镜像加 `deploy/production-like-test/compose.webui.override.yml` 起 WebUI，该文件的 `environment` 是 `!override`，所以 Ledger 23 的九个变量必须写在这个文件里，镜像本身不带。

以下是设计时我做的选择，用户没有逐条确认，评审时请重点看：

- 任务列表不单独建表：它是 `dispatch_tasks` 的调用参数，各任务的状态来自成员聊天。
- 每一份任务列表确认一次；追加任务算新列表。修改通过给团队领导提意见完成，不提供直接编辑任务的界面。
- 上传 Skill 的名字继续全局唯一，`created_by` 当所有者；新上传默认私有。
- 对外任务的进度用轮询，不做推送。
- 只有已发布的智能体能对外开放。
- 命令行工具用 Python 标准库单文件。
- 管理员保留按人或分组授权的对话框；员工只有发布开关。
- 原生 Skill 不提供逐人关掉：它本来就是每次对话手动选的。
- 外部任务的运行令牌固定 24 小时，不做成配置项。
- "添加后才启用"对原生 Skill 是列表规则，不是访问控制；已发布的 Skill 仍然人人可读。
- 确认开关放在输入框的功能菜单里，状态记在用户设置里，关掉后一直保持到再打开；它只管网页对话；对外任务不读这个设置，默认免确认，由提交参数决定（Ledger 26）。
- "管理员添加的 Skill"按所有者当前是否为管理员判断，不单独存标记。
- 智能体绑定的上传 Skill 不会替使用者自动添加：召唤前提示，由使用者点一次添加。
- 成员过程和任务状态靠每秒轮询更新，不走 socket 推送。文字会比逐字流式晚不到一秒。
- "分享只有发布一种"只体现在智能体编辑页和技能中心的界面上，不改全局的分享权限开关。
