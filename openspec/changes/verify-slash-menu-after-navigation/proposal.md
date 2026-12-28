## Why

(#1395) 返回新对话时，上一轮已保存的斜杠可能先打开菜单。旧测试随后输入第二个斜杠，既可能错过清单，也会关掉菜单。

## What Changes

- 在同一文档对照上一轮斜杠已保存和未保存时序。
- 对每轮实际请求和可见菜单分别验证个人选择。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ocu-uploaded-skill-ui` — 旧请求或双斜杠可能让开关持久性验证失真。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 旧请求或双斜杠可能让开关持久性验证失真。
- Selected risk packs: Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [tasks.md](tasks.md)
