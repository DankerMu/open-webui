## ADDED Requirements

### Requirement: Prepare independently of selecting a chat agent

对话选择器 SHALL 为可用且有准备项的智能体和团队提供与中心相同的个人配置窗口。只有 `webui-agent-preparation` 所定义的缺项才显示「需准备」。点击标记或用键盘打开配置 SHALL NOT 选中、移除或切换智能体，不改变当前会话、草稿或其他选择。普通选择仍按原行为执行。大模型和仅用于选择的控件不展示此入口。

#### Scenario: Open from a filtered list

- **WHEN** 员工在按类别筛选的多选列表中打开某个团队的「需准备」
- **THEN** 窗口显示该团队的准备项，原选择不变，返回后可照常通过列表行选择该团队

#### Scenario: Change or clear after first use

- **WHEN** 员工为当前智能体保存有效资料且没有其他缺项
- **THEN** 标记消失，仍有可访问的配置入口，重新打开可以修改或清空，清空后标记恢复

#### Scenario: Enter without using the center

- **WHEN** 员工打开已有会话、通过直链进入或直接选择缺项的智能体
- **THEN** 当前选中项旁可见可点击的「需准备」，不自动弹窗，不阻断发送，保存后下一次请求使用新选择

#### Scenario: Other selectors

- **WHEN** 员工查看对话里的大模型或编辑智能体时挑选底层大模型
- **THEN** 这些条目没有准备入口或标记，原有类别、筛选和排序行为不变
