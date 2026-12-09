# Glossary

Open WebUI fork that embeds an Open Computer Use (OCU) workspace and ONLYOFFICE editing for a LAN deployment. Terms below are this project's own; generic Open WebUI / FastAPI / Svelte vocabulary is not listed. Source of the definitions: `docs/plans/` (2026-09-20 review).

## Language

**工作区 (workspace)**:
一个聊天对应的 OCU 沙箱与其工作区文件目录的总称，以 `chat_id` 为唯一键，没有独立的 `workspace_id`。
_Avoid_: workspace_id, session, environment, 工作空间（那是 Open WebUI 的工作空间板块）

**工作空间 (Workspace section)**:
Open WebUI 的工作空间板块，包含智能体、技能、知识库、提示词、工具五个页签；智能体就是在这里创建的自定义模型。它不是一个聊天的工作区：工作区是一个聊天对应的 OCU 沙箱与工作区文件。
_Avoid_: 工作区（那是一个聊天的 OCU 工作区）, workspace（单用，与工作区混淆）

**沙箱 (sandbox)**:
OCU 为一个聊天启动的 Docker 容器 `owui-chat-{chat_id}`，智能体在其中执行代码、浏览网页、运行终端。
_Avoid_: container (when meaning the chat's runtime), VM, agent box

**工作区文件 (workspace files)**:
一个聊天里用户与智能体共用的唯一文件目录：上传的与生成的文件都在这里，双方都可修改。宿主机上是 `{BASE_DATA_DIR}/{chat_id}/outputs`（目录名沿用），沙箱内挂载为 `/mnt/user-data/files`；侧栏列出的就是它。智能体的私有临时区 `/home/assistant` 不属于工作区文件。沙箱内没有单独的 uploads 或 outputs 路径。
_Avoid_: 产物 / outputs（Plan 1 旧称，只在指宿主机目录名或既有接口名时使用）, uploads（作为用户可见的分类）, artifacts (reserved for WebUI's native HTML/SVG Artifact panel)

**revision**:
工作区文件每次被检测到变化时单调递增的每聊天计数器；侧栏判断文件是否变化的依据。mtime 只作展示，不是身份。
_Avoid_: version（留给 Office 的「版本」）, mtime, timestamp

**file_id**:
工作区文件的稳定标识，由 path 索引与 (size+SHA-256) 索引共同维护；改名延续、路径复用不继承。
_Avoid_: path (as identity), inode, filename

**版本 (version)**:
Office broker 为一个文档保存的不可变内容快照，按 SHA-256 存放，每文档单调编号，带来源（保存、自动保存、关闭、恢复、冲突、被覆盖的工作区内容）与是否已发布。历史不原地改写。
_Avoid_: revision（那是工作区文件的变化计数器）, snapshot, backup

**persist / publish**:
Office 保存的两个内部阶段。persist = 把编辑器（ONLYOFFICE）交回的内容存为不可变版本并写保存回执，不改工作区文件；publish = 在 fence 窗口内原子替换工作区文件并向 outputs broker 登记。用户点保存与关闭会话都是 persist 后立即 publish；每 5 分钟的自动保存只 persist。界面上只有一个「保存」，不把两个阶段暴露成两个按钮。
_Avoid_: save (ambiguous), commit (git sense)

**fence**:
publish 窗口内对沙箱写入者的围栏，始终在 per-chat 锁内：容器在运行则 pause → 替换 → unpause（暂停失败即发布失败），容器未运行则直接替换；与容器 launch 共用同一把锁。
_Avoid_: lock (alone), freeze, mutex

**上传 skill (uploaded skill)**:
管理员在 WebUI 以 ZIP 上传的 OCU skill，名字取自 `SKILL.md` frontmatter 的 `name`，ZIP 字节存在 WebUI 数据库 `ocu_skill` 表里；WebUI 按授权和个人开关把它提供给 OCU，OCU 只读挂载到沙箱的 `/mnt/skills/user/{name}`。不同于随 OCU 镜像发布的内置 skill，也不同于 Open WebUI 原生 Skills。
_Avoid_: 自定义 skill, native skill（指 Open WebUI 原生 Skills）, 内置 skill（指随 OCU 镜像发布的 skill）

**智能体 (agent)**:
智能体就是工作空间里的自定义模型，即 `model` 表中 `base_model_id` 非空的一行，不另建实体。创建者给它配提示词、大模型、知识库、工具和 Skill；发布就是一条 `user:*:read` 授权。
_Avoid_: 专家（已弃用）, 模型（指自定义模型时）

**主智能体 (main agent)**:
主智能体就是现在的默认对话界面，用户可以给它切换大模型。它拿不到委派、定时器和 `dispatch_tasks`。
_Avoid_: 默认模型, 智能体（单用时指自定义模型）

**大模型 (LLM)**:
智能体和主智能体底下真正生成回答的语言模型，对话选择器里不带类别标记的那一类；管理员的大模型设置页仍叫 `Models`。员工能选哪些大模型，由管理员给它建行并授权决定。
_Avoid_: 模型（单用）

**智能体团队 (agent team)**:
智能体团队是带成员名单的智能体：它的 `meta.team.members` 是非空数组，它自己就是团队领导。成员是对已有智能体的引用，不是副本；不做团队套团队。
_Avoid_: 分组（那是 Open WebUI 的用户分组）, multi-agent

**团队领导 (team leader)**:
智能体团队自己在对话里的角色：用户与它对话，它提出任务列表，用 `dispatch_tasks` 把任务派给成员，并汇总成员的结果。只有团队领导能委派；成员沿用它的工具，共用它的沙箱和工作区文件。
_Avoid_: 主理人（已弃用）, 主智能体（那是默认对话界面）

**成员 (member)**:
智能体团队成员名单里的一项，是对一个已有智能体的引用，不是副本。成员的提示词、大模型和知识库来自它自己的定义，工具沿用团队领导的；每个任务在一条成员聊天里运行，成员不能再派发，也拿不到 `ask_user`。成员之间不直接发消息。
_Avoid_: subagent（指上游 `delegate_task` 的委派）, worker

**任务列表 (task list)**:
团队领导调用 `dispatch_tasks` 时提出的一组任务，每项指定一个成员、任务内容和可选的依赖。默认经用户确认后才开工，用户也可以提修改意见让团队领导给出新列表；确认开关关掉时直接执行。每一份任务列表确认一次。任务列表由 Plan 3 后续的工作包构建（WP6 团队后端、WP8 团队界面），目前还不存在。
_Avoid_: 计划（Plan 3 不做成员提交计划的审批）, todo list

**调用方 (external caller)**:
公司内网其他受信团队使用对外任务服务的账号，由管理员创建：一把密钥、一个不能登录网页的专用用户，以及管理员开放给它的已发布智能体和团队名单。调用方通过任务接口和命令行工具调用，运行与员工隔离，调用方之间也隔离；调用方不是员工。调用方由 Plan 3 后续的工作包构建（WP9 对外服务后端、WP10 命令行与管理界面），目前还不存在。
_Avoid_: client, 个人密钥用户（员工用个人密钥从外部调用已废弃）
