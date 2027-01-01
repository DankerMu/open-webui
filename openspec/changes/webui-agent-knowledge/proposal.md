# Plan 3 WP4 · 智能体知识库模式与召唤准备

## Why

同一个智能体服务多位员工时，作者无法让每个人只接入各自选择的资料。现有内置工具在没有绑定时还能搜索整个可读库，员工也可能到开始对话才发现脚本包没有添加。

## What Changes

- 作者可选随附或使用者自配。缺省仍为随附。切换到自配须确认解除随附绑定，保留原件。个人选择不随智能体发布。
- 员工按智能体一次配置知识库、单个文件和笔记，在不同会话和团队复用。按请求复核权限。自配模式的内置读取限定在有效选择、明确附件和当前会话文件夹。
- 智能体中心和聊天选择器共用准备窗口。可分成员保存、添加脚本包、手动开启已关闭项、跳过或重试。保存时才上传个人文件，取消时保护已有引用。
- 同步权限说明、使用指南、验证矩阵和领域契约。实施前置为已归档的 WP3。团队运行和对外服务留给后续工作包。

## Capabilities

### New Capabilities

- `webui-agent-knowledge-config`：个人配置读写、授权和生命周期。
- `webui-agent-knowledge-runtime`：按请求解析资料并限制内置工具的读取范围。
- `webui-agent-preparation`：自配资料、个人上传、成员和脚本包的准备与重试。

### Modified Capabilities

- `webui-agent-center`：编辑器模式、缺省处理、卡片入口和召唤。
- `webui-agent-publish-rules`：运行时隔离生效后，对自配模式豁免随附库公开校验。
- `webui-selector-kinds`：在聊天选择器提供独立于选择动作的准备入口和提示。

## Impact

[Plan 3 §2、§4、数据迁移和验收](../../../docs/plans/2026-12-08-agent-platform.md) 点名的 `add_agent_knowledge_config`、`/api/v1/agents`、智能体写路径、模型解析、检索和内置工具、文件上传与清理、智能体编辑页及召唤入口。复用 WP3 技能服务与现有存储，无新依赖、OCU 协议或生产部署。本变更规划后续实现，当前不修改应用和数据库。

## 分项实施与验证

### #1440 · 个人配置表

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 主键错序会混淆个人选择，迁移中断可能使版本号与表结构不一致。
- Selected risk packs: Schema, Shared state, Legacy compatibility, Rollback, Migration notes
- Evidence floor: [任务 1.1](tasks.md) 的真实存量迁移测试、空库往返、后端和文档检查。

### #1441 · 智能体知识库模式默认值

- Issue type: bugfix
- Fixture level: expanded
- Upstream suggested level: compact (override: 两个列表入口与聊天共用同一注册表，须验证兼容性)
- Blast radius: 全局默认值可能使没有显式声明模式的智能体意外改用自配。
- Selected risk packs: Public API, Shared state, Config, Legacy compatibility
- Evidence floor: [任务 2.1](tasks.md) 的模型列表响应回归、后端测试及覆盖门禁。

### #1443 · 自配模型读取与空范围

- Issue type: bugfix
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 模型读回可能泄露作者绑定，清空绑定又可能开放全库检索和独立文件、笔记读取。
- Selected risk packs: Public API, Auth, Shared state, Error handling, Legacy compatibility
- Evidence floor: [任务 4.1](tasks.md) 的模型读取、冷热缓存与空范围聊天回归，后端测试、覆盖门禁和冒烟。

### #1442 · 自配智能体的文件授权

- Issue type: bugfix
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 残留附件可能让智能体所有者或获分享者读写他人的文件，误过滤则会切断合法分享。
- Selected risk packs: Auth, Public API, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 3.1](tasks.md) 的真实文件授权、接口拒绝与独立授权对照，后端测试、覆盖及冒烟。

### #1444 · 智能体身份代际

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 身份复用会让旧页面指向重建后的智能体，普通编辑换代则会误判现有页面过期。
- Selected risk packs: Public API, Schema, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 5.1](tasks.md) 的模型写入、重建、并发与回滚回归，后端测试、覆盖门禁和冒烟。

### #1445 · 智能体身份与个人选择

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 新身份可能继承原使用者的选择，普通编辑或写入失败可能误删选择。
- Selected risk packs: Public API, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 6.1](tasks.md) 的模型写入、删除和回滚回归，后端测试、覆盖门禁及冒烟。

### #1446 · 账号注销与个人选择

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 注销后可能遗留个人选择，按智能体清理会误删其他使用者的配置，提前提交则无法随用户行回滚。
- Selected risk packs: Public API, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 7.1](tasks.md) 的账号删除、隔离、回滚和重试回归，后端测试、覆盖门禁及冒烟。

### #1447 · 本人配置读取

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 身份或读权判断错误会泄露他人选择与失效资料，误把故障当空值会误导后续重存。
- Selected risk packs: Public API, Schema, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 8.1](tasks.md) 的真实会话、身份版本、撤权恢复和故障回归，后端测试、覆盖门禁及冒烟。

### #1448 · 本人配置写入

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 过期请求可能写入新智能体，部分保存可能丢失原选择或绑定无权读取的资料。
- Selected risk packs: Public API, Schema, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 9.1](tasks.md) 的真实条件写入、整组拒绝、回滚和身份并发测试，后端覆盖门禁及冒烟。

### #1449 · 个人暂存上传与撤销

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 上传重放或迟到可能复活已取消的文件，撤销若混淆归属或引用会误删其他人或已提交的资料。
- Selected risk packs: Public API, Auth, Schema, Shared state, File IO, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 10.1](tasks.md) 的真实会话和隔离存储测试，含处理中取消、原身份撤销与引用保护，后端覆盖门禁及冒烟。

### #1450 · 暂存清理中断与重试

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 清理中断可能留下无人引用的原件或索引，重试若丢失原身份边界则会误删同键新文件。
- Selected risk packs: Public API, Auth, File IO, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 11.1](tasks.md) 的两处删除故障、两种撤销重试、同键重放与换代隔离测试，后端及文档门禁。

### #1451 · 暂存文件随配置转正

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 提交与撤销次序错误会丢失个人文件，部分登记可能泄露他人或其他成员的暂存资料。
- Selected risk packs: Public API, Auth, Schema, Shared state, File IO, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 12.1](tasks.md) 的真实 PUT、两种撤销、回滚重试和解绑保护测试，后端覆盖门禁及冒烟。

### #1452 · 自配请求按调用人解析

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 共享模型副本或沿用旧授权会串用资料，空选择可能重新开放全库。
- Selected risk packs: Public API, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 13.1](tasks.md) 的并行请求、实际模型选择、权限复核、历史重试与兼容性测试，后端门禁、冒烟和文档检查。

### #1453 · 自配请求的检索输入

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 误认累计附件、信任集合名或绕过文件夹授权会让旧资料或未选资料进入回答。
- Selected risk packs: Public API, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 14.1](tasks.md) 的传统检索实参、跨轮重试、文件夹授权与拒绝测试，后端门禁、冒烟和决策检查。

### #1454 · 原生知识提示和库内检索

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 工具实参、提示或来源若绕过本轮范围，会暴露未选库、其他账号或上一轮的资料。
- Selected risk packs: Public API, Auth, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 15.1](tasks.md) 的双账号真实请求、工具调用、跨轮正文和来源测试，后端门禁、冒烟和决策检查。

### #1455 · 知识文件系统命令

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 目录、名称解析和文件打开若采用不同范围，会暴露未选资料或串用他人的选择。
- Selected risk packs: Public API, Auth, Shared state, File IO, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 16.1](tasks.md) 的双账号真实请求和命令回归、后端门禁、冒烟与决策检查。

### #1456 · 按 ID 读取和聊天文件工具

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 文件查看、搜索和聊天附件任一入口放宽范围，都可能泄露未选文件或关联库的名称、正文与来源。
- Selected risk packs: Public API, Auth, Shared state, File IO, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 17.1](tasks.md) 的双账号请求装配与真实文件工具调用、后端门禁、冒烟与决策检查。

### #1457 · 独立笔记工具和编辑读取

- Issue type: feature
- Fixture level: expanded
- Upstream suggested level: expanded (agree)
- Blast radius: 重复注册或笔记聊天自动装配可能泄露未选笔记的摘要、原文或匹配结果，甚至改写原件。
- Selected risk packs: Public API, Auth, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 18.1](tasks.md) 的双账号真实请求、工具调用与写入和通知断言，后端门禁、冒烟及决策检查。
