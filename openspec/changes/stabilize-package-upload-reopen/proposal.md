## Why

(#1388) 员工首传的通知可能挡住下一次上传操作，若一直等到用例超时，遗留的已发布脚本包会影响同栈列表计数。

## What Changes

- 用可控的通知遮挡对照验证再次打开上传窗口。
- 给操作失败后的清理留出时间并保留原始错误。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ocu-uploaded-skill-ui` — 同栈验收依赖每轮测试资源独立清理，失败不能改变后续可见条目。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 同栈验收依赖每轮测试资源独立清理，失败不能改变后续可见条目。
- Selected risk packs: Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [tasks.md](tasks.md)
