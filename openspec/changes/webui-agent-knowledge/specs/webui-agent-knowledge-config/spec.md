# Personal agent knowledge configuration

## Purpose

使用者为每个智能体单独保存自己可读的知识库、文件和笔记，在不同聊天和团队中复用。配置随权限变化生效，个人资料不会随智能体公开。取消准备时只回收本次尚未使用的上传。

## ADDED Requirements

### Requirement: Configuration belongs to the signed-in user and the selected agent

服务端 SHALL 在 `/api/v1/agents/{id}/knowledge` 提供 GET 和 PUT。路径须完整识别含斜杠、空格的智能体 ID。只允许已验证用户访问本人对可读、已启用、自配模式智能体的选择，沿用智能体读取授权，无须编辑权限。管理员、作者和团队领导均不能代读、代写。个人配置 SHALL NOT 进入智能体元数据、授权、导出或公开依赖。

#### Scenario: One choice across chats and teams

- **WHEN** 甲对 `team/a b` 保存资料，在新聊天、已有聊天或另一团队里再次访问这个成员
- **THEN** 各入口读到同一份选择，甲对其他智能体的选择和乙对同一智能体的选择独立
- **AND** 未配置的乙 GET 返回 200 和 `{"knowledge":[],"unavailable_count":0}`，即使乙是作者或管理员也看不到甲的选择

#### Scenario: Access and mode checks

- **WHEN** 未登录或未验证用户读写配置，或已验证用户读写不存在、无权读取、已停用的智能体或普通大模型
- **THEN** 前者收到 401，后者统一收到 404，无配置详情或写入
- **AND** 可读且启用的智能体仅在 `meta.knowledgeMode` 严格等于 `user` 时开放，随附、缺省或未知模式返回 409

### Requirement: Replace a selection as one validated set

PUT SHALL 只接受 `{"knowledge":[{"type":"collection","id":"…"}]}` 形式的完整选择。类型限 `collection`、`file`、`note`，ID 为非空且非全空白的字符串。按类型和 ID 组合去重，保留首次出现顺序。服务端 SHALL 逐项核验当前用户对原件的读取权和适用的功能权限，禁止个人绑定本身产生授权。文件须已处理成功。GET 和成功的 PUT SHALL 返回 200 和 `{knowledge:[{type,id,name}], unavailable_count:整数}`，名称取自当前原件。保存整组成功或整组保留旧值。

#### Scenario: Mixed references and clearing

- **WHEN** 用户同时保存同名或同 ID 的知识库、文件、笔记和重复的同类引用
- **THEN** 三类分别保留，同类同 ID 只出现一次，重试相同 PUT 结果一致
- **AND** 保存 `{"knowledge":[]}` 只清空本人对这个智能体的选择，失效计数归零，原件、授权和其他配置不变

#### Scenario: Reject malformed or untrusted data

- **WHEN** 请求缺少列表、传入 null、空白 ID、非字符串 ID、未知类型，或额外提交用户 ID、名称、正文、集合名等字段
- **THEN** PUT 返回 422，原配置不变

#### Scenario: Refuse the entire invalid selection

- **WHEN** 任一条目不存在、不可读、文件处理未成功或用户无笔记功能权限却提交笔记
- **THEN** PUT 统一返回 403，不透露目标是否存在、名称或所有者，合法部分也不单独写入
- **AND** 写入故障不得报告成功，重读仍为上次完整提交，其他成员已保存的配置不受影响

### Requirement: Recheck access without forgetting temporarily unavailable references

服务端 SHALL 每次读取时重新校验各条目的权限和可用性。只返回当前可读且有效的条目，`unavailable_count` 仅统计其余已保存条目，不返回失效项的类型、标识、名称或内容。读取 SHALL NOT 改写原选择。权限查询或存储故障须明确报错，不得将故障当成空配置或沿用旧的可读结果。

#### Scenario: Revocation and recovery

- **WHEN** 文件被删除、知识库撤销组授权或笔记功能被关闭
- **THEN** 剩余可用条目照常返回，全部失效时列表为空且计数为失效总数
- **AND** 未重新保存时恢复授权的条目按原顺序重新出现，重新保存后只按新选择返回

### Requirement: Preserve choices only for the same agent

同一所有者的同一智能体切回随附时 SHALL 停用并保留个人选择，再切回自配时重新核验。删除、变成普通大模型或更换所有者时 SHALL 同步清除该智能体下所有人的个人配置，保留资料原件。单条、批量、导入和同步写入均须遵守这些规则。

#### Scenario: Temporary mode change

- **WHEN** 作者切到随附后又恢复自配，期间有一项资料失权
- **THEN** 随附期间不能读写个人选择，恢复后只见有效项和失效计数

#### Scenario: Replacement and rollback

- **WHEN** 智能体删除后复用同一 ID，或同步后该 ID 归另一位作者
- **THEN** 新智能体没有继承任何个人选择，旧请求不得把旧配置写回新智能体
- **AND** 删除或换主操作回滚时原选择也保留，未受影响的智能体配置不变

### Requirement: Prepare personal uploads and protect committed files

保存时才可向 `POST /api/v1/agents/{id}/knowledge/uploads` 提交单个文件。服务端 SHALL 执行与配置相同的身份、智能体和模式检查，沿用聊天文件上传权限及文件限制。成功后返回本人文件的 `file_id` 和仅用于本次上传清理的不透明 `receipt`。首次开放 POST 时 SHALL 同时支持按回执和无回执两种取消方式。上传本身不改变选择。成功 PUT 绑定时 SHALL 同步解除该文件的待清理状态，此后解除绑定也不能凭旧回执或旧幂等键删除原件。

#### Scenario: Upload and retry

- **WHEN** 使用者没有聊天文件上传权限却直接提交上传
- **THEN** 返回 403，不创建文件，不改变配置
- **AND** 有权者上传处理成功但配置保存失败时，可复用本次成功上传重试，无须再次上传同一份文件

#### Scenario: Cancel with a receipt

- **WHEN** 本人请求 `DELETE /api/v1/agents/{id}/knowledge/uploads/{receipt}` 取消未完成的准备
- **THEN** 服务端核实回执、上传者和目标，只有本次新上传、仍待清理且无人引用的文件才可删除，同时清理其存储和索引，重复取消不扩大删除范围
- **AND** 他人回执、其他智能体的回执、伪造回执或仅提供文件 ID 均不能删除文件或泄露文件信息

#### Scenario: Saving and cancellation race

- **WHEN** 取消与绑定并发，绑定成功但响应丢失，或文件已被其他配置、聊天、知识库等引用
- **THEN** 已成功绑定或已被引用的文件保留，取消先删除的文件不能再绑定成功
- **AND** 来源或引用无法核实时保留文件，清理故障可见、可重试，不得报告已清理

### Requirement: Reject stale targets and recover uncertain uploads

成功 GET SHALL 携带智能体身份版本 ETag。PUT 及 POST 上传须提供 If-Match，身份与模式检查通过后，缺少条件返回 428，版本过期返回 412。个人保存、同身份编辑和同一身份的模式往返不更换身份。上传 SHALL 接受调用者为每件文件生成的 Idempotency-Key，按本人和目标身份隔离，缺失或空白返回 422。两种取消方式 SHALL 共用上传归属、待清理状态、引用和并发保护判定。取消仅核验已验证的本人、原目标 ID 和原身份版本，不要求对现智能体仍有权限，不授予读取、上传或绑定能力。

#### Scenario: Recreate before saving

- **WHEN** 用户读取配置后同一秒内同 ID 智能体被删后重建，随后用此前的身份版本提交选择或上传
- **THEN** 即使新目标可读且仍为自配也返回 412，不写入新目标，不上传
- **AND** 同身份请求未提供 If-Match 时返回 428

#### Scenario: Recover an upload response

- **WHEN** 成功上传后响应丢失，同用户向相同目标以相同键和相同内容重试
- **THEN** 返回原文件和回执，不产生第二份文件；相同键换内容返回 409
- **AND** 取消后在原身份和权限仍有效时重放同键 POST 返回 409，不复活已清理的文件，旧回执不能清理新身份的上传

#### Scenario: Cancel without a receipt after access changes

- **WHEN** POST 响应丢失，智能体又被停用、撤权、删除、换主或以同一 ID 重建，本人向 `DELETE /api/v1/agents/{id}/knowledge/uploads` 提交原 `If-Match` 和原 `Idempotency-Key`
- **THEN** 只能撤销本人在原身份下的该次上传，按回执取消的同一规则清理待回收文件、存储和索引，重复撤销安全
- **AND** 已转正或被引用的文件、他人上传、新身份下同键上传不受影响，不能借撤销创建上传、绑定资料或获得文件信息

#### Scenario: Cancellation reaches the server before the upload

- **WHEN** 带本人原身份版本和幂等键的撤销先于上传到达，或文件尚在处理中
- **THEN** 服务端 SHALL 记住此范围内的撤销，阻止迟到或重放的同键上传成功，拒绝时返回 409，不能产生可绑定文件，已产生的未引用临时内容须按相同规则清理
- **AND** 无回执撤销缺少 `If-Match` 返回 428，缺失或空白 `Idempotency-Key` 返回 422，均不影响任何上传

#### Scenario: A user is removed

- **WHEN** 删除用户的事务成功或回滚
- **THEN** 成功时清除该用户的选择，回滚则保留，其他用户的选择不受影响

### Requirement: Store independent selections without changing existing business data

迁移 SHALL 从既有版本建立空的 `agent_knowledge_config`。每对 `(user_id, agent_id)` 只有一行，允许按智能体查找多位使用者的配置，保留资料引用顺序和更新时间。升级、降级和再次升级 SHALL 保留原有业务数据。

#### Scenario: Independent keys and ordered choices

- **WHEN** 甲为 A 保存有序资料，乙也为 A 保存资料，甲为 B 保存空列表
- **THEN** 三行互相独立，可按 A 查到两行，原样读回顺序及时间，重复插入甲和 A 的组合被拒绝

#### Scenario: Reversible schema change

- **WHEN** 在带用户、智能体和授权的旧库升级、降级并重新升级
- **THEN** 原有业务行不变，降级只移除新增结构，重升得到空表及索引
- **AND** SQLite 迁移中途失败时，结构与版本都留在原状态且可重试

### Requirement: Keep agent generations under server control

服务端 SHALL 为新建、同 ID 重建、换主及由普通大模型转成的智能体生成新的随机代际。缺少代际的既有智能体 SHALL 使用稳定初代标识。客户端不得指定、替换或复制代际。

#### Scenario: Preserve the same agent

- **WHEN** 同一所有者编辑智能体、更换其基础大模型、切换知识库模式、停用再启用、导入更新或同步同一智能体
- **THEN** 身份保持不变，即使客户端省略或伪造代际，旧行也保持原身份

#### Scenario: Replace the agent despite replayed metadata

- **WHEN** 同秒以相同 ID 重建、同步换主，或智能体转为普通大模型后再转回，写入时带有原代际
- **THEN** 新智能体的代际与旧值不同，复制定义到其他 ID 也不会继承原代际
- **AND** 失败回滚保留原身份，并发编辑不得恢复被替换的代际
