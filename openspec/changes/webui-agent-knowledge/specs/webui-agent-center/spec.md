## MODIFIED Requirements

### Requirement: Summon opens a chat with the agent

启用中的智能体卡片 SHALL 提供召唤（`Summon`）。召唤时按 `webui-agent-preparation` 核对本人当前状态，没有缺项时直接打开 `/?models=<id>`，ID 按 URL 编码。有缺项时先打开准备窗口，允许准备后继续或跳过。禁用的智能体 SHALL NOT 提供召唤。点击控件之外的卡片区域不执行操作。

#### Scenario: Summon

- **WHEN** B 点击无需准备的智能体 `team/a b` 卡片上的召唤
- **THEN** 浏览器打开 `/?models=team%2Fa%20b`

#### Scenario: An inactive agent

- **WHEN** 智能体已禁用
- **THEN** 卡片没有召唤控件

#### Scenario: Continue or cancel

- **WHEN** B 召唤缺少个人配置的团队，窗口里有一项保存失败
- **THEN** B 可重试或跳过并打开原团队的新对话，取消则留在中心
- **AND** B 完成所有准备后再次召唤时直接进入对话

### Requirement: Agent bindings follow the publish rule's reading

The chat page SHALL read an agent's `meta.skillIds` as the publish rule reads it: only an array counts, and only its distinct non-empty string entries, before it filters them against the reader's active Skills. The default-metadata merge SHALL NOT fill `skillIds`, `ocuSkills`, `knowledge`, `knowledgeMode`, `team` or `hidden` into an agent entry. Other defaults keep applying.

#### Scenario: A malformed stored skillIds

- **WHEN** a reader opens a chat with an agent whose `meta.skillIds` is a string, an object or a number
- **THEN** no Skill is preselected and the chat page's defaults do not throw

#### Scenario: Defaults hold bindings

- **WHEN** the model defaults hold `skillIds`, `knowledge` and `hidden`
- **THEN** an agent entry in the model list carries none of them, and an LLM entry still gets them

#### Scenario: A default cannot opt an agent into personal knowledge

- **WHEN** 默认元数据含 `knowledgeMode: "user"`，一个智能体没有设置模式
- **THEN** 该智能体仍使用随附模式，其他智能体显式保存的模式保持不变

## ADDED Requirements

### Requirement: Authors choose how agents obtain knowledge

智能体的创建和编辑页 SHALL 提供「随附」（`bundled`，缺省）和「使用者自配」（`user`），保存到 `meta.knowledgeMode`。随附沿用原资料选择和发布校验。自配隐藏随附选择，说明每人配置一次，不显示或提交使用者的个人资料。切换到自配前 SHALL 明示保存将解除全部随附绑定并保留原件，要求作者确认。管理员的大模型设置页不提供此选项。

#### Scenario: Confirm an editor change

- **WHEN** 作者将带知识库、文件和笔记的随附智能体改为自配，确认并保存成功
- **THEN** 再次打开为自配，已解除全部随附绑定，原件、技能、工具、其他未改字段及原有授权规则保持不变

#### Scenario: Cancel or fail to save

- **WHEN** 作者拒绝解除绑定、取消编辑或保存失败
- **THEN** 服务端原模式和绑定保持不变，拒绝确认时不提交更改，失败后可恢复原选择并重试

#### Scenario: Reopen the editor

- **WHEN** 作者创建自配智能体，读者配置个人资料后，作者再切回随附
- **THEN** 作者能选新的随附资料，不会看到读者的选择，也不会自动恢复已解除的随附绑定

#### Scenario: Existing settings

- **WHEN** 编辑未设模式的智能体或打开管理员的大模型设置
- **THEN** 前者显示随附及原资料，后者保留原设置且没有模式选项

### Requirement: Readers can manage personal choices from a card

启用且可读的智能体或团队有自配或脚本包准备项时，卡片 SHALL 为使用者提供独立于编辑权限的准备入口。仅在 `webui-agent-preparation` 定义的缺项存在时显示「需准备」。通过此入口修改或清空不触发召唤。

#### Scenario: Change a saved selection

- **WHEN** 只有读权的员工在已配好的卡片上打开准备窗口并清空本人的资料
- **THEN** 页面留在中心，卡片从无缺项变为需准备，员工仍不能编辑智能体
