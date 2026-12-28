# Glossary

Open WebUI fork that embeds an Open Computer Use (OCU) workspace and ONLYOFFICE editing for a LAN deployment. The project-specific terms below follow the [plans](../docs/plans/) and the [skill permission guide](../docs/agent-platform-permissions.md).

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

**技能中心 (skill center)**:
「工作空间」里的「技能」页签，地址为 `/workspace/skills`。所有已验证员工都能进入。「全部」列出本人可读的说明型技能和脚本包。「我的」只列其中由本人创建或添加的项。页签数字是未筛选的「全部」总数。关闭 OCU 工作区后仍可使用说明型技能。

**说明型技能 (native skill)**:
在 WebUI 内编写的技能，以原生 ID 标识。手选时只列个人可用项。智能体用 `meta.skillIds` 绑定，调用时按当前聊天者的读取权和全局启用状态决定是否注入，绑定不要求个人添加。

**上传 skill (uploaded skill)**:
界面称「脚本包」。管理员或具备 `workspace.skills` 的员工可上传 ZIP。英文名取自 `SKILL.md` 文件头的 `name`，与显示名分开。WebUI 在 `ocu_skill` 表保存 ZIP，以 `created_by` 标识所有者。首次上传默认私有。OCU 把符合条件的包只读挂载到沙箱的 `/mnt/skills/user/{name}`。智能体用 `meta.ocuSkills` 保存英文名，与同名原生 ID 分开。

例如，员工发布脚本包后，同事无需添加就能读取、下载。要在聊天里手选，同事还须添加。已关闭个人开关时，即使重新添加也不可用，需另行打开开关。

**内置技能 (built-in OCU skill)**:
随 OCU 一起提供，由 OCU 管理。它不在技能中心的两类记录中，不能通过上传同名 ZIP 替换，也不受脚本包个人开关控制。

**发布、添加与个人可用**:
发布给所有人读取权（`user:*:read`）。添加是某个账号对某一类技能的个人选择，不授予读取权。个人可用要求当前可读，且本人拥有、本人已添加或当前管理员拥有并已公开，三者至少满足一项。说明型技能还须全局启用，脚本包还须本人没有关闭。

例如，当前管理员拥有且已公开的包对同事默认可用。同一管理员拥有但只分享给某组的包，组员能读到，仍须添加。管理员代员工发布不会改变包的所有者。所有者不再是管理员后，其他人的默认资格随之消失，已有的个人添加和关闭记录仍生效。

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
