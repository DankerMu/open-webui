## Purpose

限定自配智能体每次生成回答时可以读取的资料。使用者只需配置一次，检索和内置工具在新对话、追问和重新生成时都遵守同一范围，每个人的选择彼此隔离。

## ADDED Requirements

### Requirement: Resolve the invoking user's choices on every request

服务端 SHALL 按实际调用者和实际选中的智能体解析资料。仅智能体自身的 `meta.knowledgeMode` 精确等于字符串 `user` 时启用自配。缺省、`bundled` 和其他值沿用随附行为。自配 SHALL 以本人的有效选择替代作者绑定，不能改变共享模型、其他请求或智能体定义。请求提供的调用者、模式、缓存模型和历史消息中的资料引用均不能覆盖服务端决定。

自配模式 SHALL 在移除运行绑定或清空运行缓存中的旧绑定之前就能拒绝越界读取。任何尚未接入范围检查的资料注入和内置读取入口 SHALL 保持关闭。智能体列表的读取、缓存命中或清空绑定都不能将自配解释为不受限的空随附模式。

#### Scenario: Safe transition and cache refresh

- **WHEN** 存量自配智能体残留作者绑定 A，用户还可读未选择的 B，分别在首次加载、缓存命中、刷新模型列表后请求，并各自开启或关闭 `kb_exec`
- **THEN** 没有任何阶段会因移除 A 而开放全库或返回 B。未接入范围检查时不注入 A，接入后只有符合本次范围的资料才能使用

#### Scenario: Concurrent readers of one agent

- **WHEN** 甲和乙同时召唤同一自配智能体，甲只选库 A，乙只选笔记 B，作者的旧绑定里还有文件 C
- **THEN** 甲的检索和工具只收到 A，乙的只收到 B，二人都不收到 C，之后的模型列表、编辑和导出均不含个人配置

#### Scenario: The selected agent determines the scope

- **WHEN** 同一人并行请求自配智能体和随附智能体，或从候选模型中实际选中自配智能体
- **THEN** 分别按实际智能体解析，随附请求仍用自己的绑定，自配请求不继承其他智能体、基础大模型或客户端提供的绑定

#### Scenario: Reuse and change

- **WHEN** 用户重新打开聊天、从直链新建对话或重新生成答案，期间已保存新的选择
- **THEN** 下一次请求使用最新选择，无需重新配置，历史对话不把原选择重新加入范围

#### Scenario: Compatibility

- **WHEN** 智能体未指定模式、指定未知值或切回随附，或者大模型行带有 `user` 字样
- **THEN** 沿用原有知识处理，不读取个人配置，原先未绑定时的正常工具行为不变

### Requirement: Recheck access without widening the scope

服务端 SHALL 在每次请求按类别复核知识库、文件和笔记的存在性、读取权限和适用的功能权限。自配可读范围只含有效个人选择、本次明确附加的资料和当前会话文件夹按既有规则允许的资料。选库允许读取库内文件，选单个文件不授权整库。相同类型与 ID 的重复引用只计一次。读取配置或权限失败时 SHALL NOT 放宽范围或沿用未验证的旧结果。

#### Scenario: Partial loss and recovery

- **WHEN** 用户保存了库 A、文件 B、笔记 C，随后 B 被删除，笔记权限被收回
- **THEN** 仍可用 A，检索、工具和新生成的引用中不出现 B、C 的详情
- **AND** 恢复笔记权限后，若期间未改选则 C 重新生效，若已另存仅含 A 的选择则 C 不再加入

#### Scenario: No valid choice

- **WHEN** 尚未配置、已清空或所有条目均已失效，且本次没有附件和文件夹资料
- **THEN** 仍可得到不查库的回答，不能检索作者绑定、用户其他可读资料或全部知识库

#### Scenario: Explicit inputs are local to the request

- **WHEN** 个人选择为空，本次明确附加文件 F，当前会话文件夹还提供笔记 N
- **THEN** F 和 N 可按原有权限参与本次回答，不写入个人选择，在其他没有这些输入的对话里不能读到它们

#### Scenario: History is not an attachment

- **WHEN** 第一轮附加文件 F，第二轮仅发文字，F 不在有效选择和文件夹内，但聊天仍保存 F，客户端提交的累计文件列表也含 F
- **THEN** 保留历史消息的文字，传统检索、内置工具和本次生成的来源都不得复用 F，不能从历史重新注入 F 的内容、地址、名称、ID、`attached_files` 或 `attached_knowledge` 标签
- **AND** 随附模式沿用原有历史附件行为

#### Scenario: Explicit reattachment

- **WHEN** 后续消息明确重新附加 F
- **THEN** 按本次读取权校验 F，有权才可重新参与检索、提示、工具和引用。失权时旧消息或本轮提交的历史副本均不能恢复访问

#### Scenario: A failed lookup is not permission

- **WHEN** 服务端无法确认某条选择或其访问权限，旧请求曾经读到过这条资料
- **THEN** 本次不能使用该条或回退全库，不能以这次查询失败为由改写储存的选择

### Requirement: Enforce the same boundary across retrieval and built-in readers

自配模式下，传统检索（`legacy`）与原生工具调用（`native`）SHALL 对检索输入、资料提示、工具执行、结果和来源采用同一范围。内置知识库浏览与查询、文件检索和读取、独立笔记搜索、查看和编辑中的读取均 SHALL 受限，包括按 ID、文件名、路径或命令直接读取。未选中的资料即使当前用户本来可读，也不能通过其他入口取得其内容、名称、摘要或来源。空范围禁止全库发现和查询。既有工具和功能开关仍然有效。

#### Scenario: Both retrieval paths

- **WHEN** 用户可读 A 和 B，只选择 A，分别以两种调用模式提问
- **THEN** 传统检索只查询 A，原生工具的资料提示和知识检索也只含 A，返回的引用不含 B

#### Scenario: File ID and membership

- **WHEN** 只选了文件 F，F 属于库 A，另一文件 G 只属于 A 且用户可读
- **THEN** `view_file` 可读 F，但 `view_file`、`view_knowledge_file`、按 ID 检索和聊天文件工具均不能读取 G 或列出 A 的其他文件
- **AND** 改选 A 后库内文件可以参与检索，不能由某文件同时属于 B 推得 B 的其他文件也可读

#### Scenario: Knowledge filesystem enabled or disabled

- **WHEN** 用户选择库 A，另有可读库 B，切换 `kb_exec` 开关
- **THEN** 开启时按 ID、路径、名称和目录命令都只能查到范围内文件，关闭时等价的列表、搜索和查询也不返回 B 的资料
- **AND** 清空范围后两种情况下都不能枚举或查询所有可读库

#### Scenario: Independent note tools and explicit attachments

- **WHEN** 已开启独立笔记工具，用户可读笔记 N 和 M，本次仅附加 N
- **THEN** `search_notes` 结果只可包含 N，`view_note` 能查看 N，即使直接传 M 的 ID 也不能读到 M
- **AND** 取消附件且没有其他选中笔记时，独立笔记工具不能返回任何笔记

### Requirement: Note edits cannot read beyond the request scope

在自配智能体的普通对话及笔记对话中，`replace_note_content` SHALL 在读取目标笔记内容、比较文本或校验范围之前检查本次资料范围与读取权限，修改还须通过既有写权限检查。笔记对话自动提供工具不扩大读取范围。

#### Scenario: Out-of-scope edit or comparison

- **WHEN** 用户对笔记 M 有写权，但 M 不在本次范围内或范围为空，分别提交整篇替换、指定区间和带预期文本的修改
- **THEN** 均被拒绝，不透露 M 是否存在、标题、内容、长度或预期文本是否匹配，不发生写入或更新通知

#### Scenario: Existing editing permissions

- **WHEN** 普通对话或笔记对话中的自配智能体尝试修改范围内的笔记
- **THEN** 只有可读且可写才按已有编辑规则处理，只读时不修改且不通知。非自配对话沿用原有笔记编辑行为
