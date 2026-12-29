## Context

- Change surface: 六处可见性判断后点击入口的浏览器测试辅助逻辑，以及 Drawio 文件响应的观察时点。
- Governing invariant: 文件面板归属于当前聊天，自动打开后不得再次切换。授权文件回执来自本次导航的目标文件。

## Goals / Non-Goals

- Must preserve: 真实界面、首次及恢复选择、明确要求点击的用例、原授权链和预览安全断言。
- Must add/change: 共享一次判定逻辑，等待目标工作区状态可判别，匹配早到的文件响应。
- Non-goals: 不改生产页面、Drawio 格式、查看器、权限或服务端偏好。不把稳定性建立在固定等待或清空已保存状态上。

## Decisions

- 在现有浏览器夹具层统一操作。按目标聊天的就绪信号判定，不能仅凭聊天容器存在或一瞬间的不可见状态。
- Sibling surfaces: `ocu-drawio`、`ocu-workspace`、`ocu-tree`、`ocu-controls`、`ocu-resources` 和 `ocu-office-fixtures` 均出现相同时序。核查不导航的调用、中文入口、已关闭及无可用列表路径。其他专门检查初始状态的场景保留独立断言。
- Seams under test: 首次描述和列表、按钮选中和区域挂载、授权重定向、预览 iframe、下载和查看器请求。
- Required evidence: 旧版 6 处可控超时、同栈重复原版首轮过其后 4 次错过响应。修复后按任务对照。

## Risks / Trade-offs

- 历史快照不能证明唯一原因，局部对照表明正常打开后没有自行关闭。
- Review focus: 目标聊天身份、就绪条件、无二次点击、响应归属和错误收尾、六处共享契约。
