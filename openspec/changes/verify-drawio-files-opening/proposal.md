## Why

在原有可见性检查和单次点击之间完成的工作区读取会自动展开文件面板，随后点击把它关掉。Drawio 和五个相似入口均已复现。另一个独立问题是同栈再次打开时会恢复已选文件，真实文件响应早于原有监听（#1372）。

## What Changes

- 统一六处面板打开判断，按目标聊天的实际状态决定是否需要打开，保留已有导航与语言差异。
- Drawio 在可能恢复文件前开始观察本次文档的文件读取，继续检查真实授权链、沙箱、下载和查看器请求。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ocu-workspace-files` — 仅覆盖 e2e 下 Drawio、Workspace、Tree、Controls、Office、Resources 已复现路径及共用测试夹具、验证说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 仅覆盖 e2e 下 Drawio、Workspace、Tree、Controls、Office、Resources 已复现路径及共用测试夹具、验证说明。
- Selected risk packs: Concurrency / shared state / ordering、Auth / permissions / secrets、Error handling / rollback / partial outputs、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
