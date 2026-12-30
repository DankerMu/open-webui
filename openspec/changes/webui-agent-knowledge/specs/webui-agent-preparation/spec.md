## Purpose

让员工从智能体卡片和对话选择器管理个人资料与脚本包。智能体和团队成员各配一次，跨会话复用，缺项可跳过，操作失败时保留已完成的选择。

## ADDED Requirements

### Requirement: Preparation reflects the invoking user and direct members

准备窗口 SHALL 按当前使用者展示智能体自身以及可读、已启用的直接成员。每个智能体只列一次，按各自的模式提供自配及脚本包操作，不递归展开团队。缺项仅指自配智能体没有有效个人资料，或有可读、未主动关闭、无默认资格且未添加的绑定脚本包。任一缺项使所在团队需准备。资料部分失效时 SHALL 提示有条目失效并提供重选，不展示失效条目的标识、名称或详情。

#### Scenario: Reuse the same member

- **WHEN** 读者为成员 A 单独配置过资料，两个团队都引用 A，其中一个团队重复列出 A，还有未配置的自配成员 B
- **THEN** 两个团队各显示一次 A 并复用同一选择，只有含 B 的团队因 B 需准备，团队领导的随附资料不替代 B 的个人选择

#### Scenario: Ineligible members

- **WHEN** 团队另有已删除、不可读、停用、重复、自引用或嵌套的成员引用
- **THEN** 不为无效引用提供配置或泄露私有详情，不产生额外缺项，不影响其他合格成员

#### Scenario: Some or all choices are lost

- **WHEN** 一项被撤权但另有可读资料，且无脚本包缺项
- **THEN** 显示失效提示并保留可读项，不自动弹出窗口
- **AND** 全部失效时显示需准备，未改选且读权恢复后重新显示有效选择

### Requirement: Personal selections are editable and isolated

使用者 SHALL 能查找、多选、移除和清空本人可读的知识库、文件及笔记，按类型和 ID 去重。功能或读取权限不足时不得显示受限资料。搜索、分页和读取失败均不得覆盖已有选择。未保存的编辑不改变生效配置。成功保存后，中心、选择器及引用同一成员的各团队 SHALL 在同一会话中反映新状态。

文件搜索 SHALL 合并本人独立文件和可读知识库文件，只列当前可读、已提交且处理成功的文件，按文件 ID 去重后再计数、分页。解绑和清空只移除选择，原个人文件可按原 ID 再选。

#### Scenario: Select across pages and kinds

- **WHEN** 使用者选中后续页的知识库、同 ID 的文件和笔记，又选中同一文件，再切换搜索词
- **THEN** 三项各保留一次，保存后在另一个对话打开仍可修改，另一使用者看不到这些选择

#### Scenario: Reuse a personal file after clearing a selection

- **WHEN** 使用者为 A 上传并保存个人文件，清空 A 的选择后为 B 搜索这个从未加入知识库的文件
- **THEN** 能找到并按原文件 ID 绑定给 B，无须重新上传，A 仍为空，其他账号不因此获得读权

#### Scenario: Distinct searchable files

- **WHEN** 同一文件既属于本人又出现在两个可读知识库中，匹配结果超过一页，还含暂存、处理失败和失权文件
- **THEN** 翻页时该文件只出现一次，受限和未就绪文件不进入结果及总数，其余有效文件均可选

#### Scenario: Revocation before save

- **WHEN** 保存时其中一个条目已失权
- **THEN** 此智能体整组不写入，提示重选，屏蔽失权详情，保留仍可读的草稿，重试成功以新选择为准

#### Scenario: Stale or failed reads

- **WHEN** 旧查询、原使用者或上一次打开窗口的结果晚于新结果到达
- **THEN** 不覆盖新状态，不泄露原使用者的选择
- **AND** 当前请求失败时提示重试，不把失败当空列表或允许用错误空值覆盖已存资料，仍可跳过继续对话

### Requirement: Personal uploads start only on save

上传 SHALL 沿用聊天上传权限和文件限制。每个智能体的待上传文件在点击保存前只留在本地。保存时由服务端复核权限，上传并处理成功后才能将文件绑定为本人的选择。取消或跳过放弃待保存的文件时，服务端 SHALL 核实本人、本次上传和当前引用，只清理本次新上传且无其他引用的文件。不得凭客户端提供的文件 ID 删除资料，也不得删除既有文件或已成功绑定的文件。无法确认时保护原件，向使用者报告清理失败并允许重试。

发起上传前，窗口 SHALL 保留本人的原智能体身份版本和逐文件幂等键。未收到上传回执时也能按原身份和键独立撤销，无须重发上传或恢复智能体访问权。撤销 SHALL NOT 创建文件、授予读取权或提交绑定。

#### Scenario: Remove a pending file

- **WHEN** 使用者选了文件后移除或关闭窗口，尚未点保存
- **THEN** 不上传文件，不发删除请求，个人配置不变

#### Scenario: Save a personal file

- **WHEN** 使用者有权限并为 A 保存文件
- **THEN** 文件归该使用者，只有 A 的个人选择新增此文件，重新打开可以看到，智能体作者和其他使用者不因此获得读权

#### Scenario: Failure and retry

- **WHEN** 点击保存前上传权限被撤销，或文件为空、超限、上传或处理失败
- **THEN** 显示错误且不替换该智能体原配置，可移除失败项或重试，不重复绑定成功项

#### Scenario: Cancel after a failed or uncertain save

- **WHEN** 文件上传后绑定失败、响应丢失或取消时仍有上传在途
- **THEN** 清理覆盖稍后完成的本次孤立上传，保护成功提交的绑定、其他会话或资料引用、非本次上传及他人文件
- **AND** 对同一取消重试不误删后来已有引用的文件

#### Scenario: Cancel without an upload receipt

- **WHEN** 上传回执丢失，随后原智能体被撤权、停用、换主或按同一 ID 重建，使用者取消或跳过
- **THEN** 本人按原身份与原幂等键撤销，迟到的上传和同键重试均不得留下或恢复孤立文件
- **AND** 不同账号、不同智能体或重建后的身份即使用了相同键也不受影响

#### Scenario: A committed file survives cancellation

- **WHEN** 保存与撤销并发，绑定已提交但回执丢失，之后使用者又清空该选择
- **THEN** 旧撤销及其重试都不能删除已经转为个人文件的原件，若撤销先成功则该次上传不得再绑定

### Requirement: Package changes require explicit action

启用 OCU 工作区时，准备窗口 SHALL 按技能中心对当前使用者的规则识别绑定脚本包，以英文名去重。提供显式添加和个人开启操作。已关闭的包显示已关闭，不自动开启，不因关闭反复弹窗。未授权或已删除的包不可操作，不披露私有详情。说明型技能不参与准备。窗口 SHALL 说明添加或开启后，须待清单刷新并新建沙箱才可挂载。

#### Scenario: An unadded package

- **WHEN** 两个成员都绑定同一可读、无默认资格、未关闭且未添加的包，包在技能中心后续页
- **THEN** 提供一次添加，跳过不写入，添加成功后两处缺项同时解除，同名说明型技能不受影响

#### Scenario: A personal switch is off

- **WHEN** 使用者已主动关闭某个包，或关闭后又移除了添加
- **THEN** 窗口提供手动开启，添加不重置个人关闭状态，开启不代替添加，没有其他缺项时关闭本身不触发需准备

#### Scenario: A default or unavailable package

- **WHEN** 绑定包归本人所有、由当前管理员拥有且已公开、已被删除或已失去读权
- **THEN** 这些包均不要求添加，后两者不能添加或开启
- **AND** OCU 工作区关闭时不请求脚本包、不显示相关操作或缺项，个人资料仍可配置

### Requirement: Independent outcomes survive retry and skip

窗口 SHALL 逐个智能体和脚本包展示操作结果，禁止重复提交进行中的同一操作。失败时保留已成功的配置、添加和开启结果，允许单独重试失败项、跳过或取消。跳过和取消 SHALL NOT 自动提交剩余草稿或回滚已成功的操作。

#### Scenario: Partial success in a team

- **WHEN** A 保存成功、B 保存失败、一个包添加成功，另一个包开启失败
- **THEN** 仅失败的操作需要重试，已成功的操作不重发，跳过后仍可使用已保存的 A 和已添加的包，后者遵循沙箱挂载时机
