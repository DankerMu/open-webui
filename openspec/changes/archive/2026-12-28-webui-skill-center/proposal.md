# Plan 3 WP3 · 技能中心

## Why

[WP2 智能体中心](https://github.com/DankerMu/open-webui/issues/1064) 已检查智能体引用的技能是否公开，但员工仍无法上传和管理脚本包。说明型技能与脚本包分散在工作空间、管理员和个人设置里，读权限还会直接决定脚本包是否进入新沙箱。

## What Changes

- 在「工作空间 → 技能」提供统一的桌面卡片、搜索和分页。「全部」列可读项，「我的」列可读的本人创建或本人添加项。所有已验证员工能消费和管理个人偏好，管理操作另查权限。
- **BREAKING** 新脚本包默认私有，员工可上传、替换和管理自己的包。保留旧授权，删除包后保留名称归属，防止同名接管。两类技能均可下载，公开与定向授权分离。
- **BREAKING** 对可读项，除本人拥有和当前管理员拥有且已公开的技能外，必须先添加才进入手选清单或新沙箱。个人关闭优先。删除设置里的两个旧入口和原生列表的额外操作。
- 接通脚本包绑定和「一并发布」。OCU 只为本次清单中可用的绑定包添加阅读指令。原生绑定保留不依赖个人添加的规则，管理员运行时按实际读取绕过配置处理。
- **BREAKING** 内部清单增加创建标识。按名称和创建标识分隔宿主缓存，按标识及摘要校验下载。一次删除后重建不会把新的私有字节写进旧挂载。

## Capabilities

### New Capabilities

- `webui-skill-center` — 两类技能的统一浏览、个人添加、授权与下载操作、原生技能管理和聊天手选。
- `webui-agent-uploaded-skill-bindings` — 编辑器绑定、回显、解除和失效项保护。

### Modified Capabilities

- `ocu-uploaded-skills` — 脚本包所有权、保留名、发布、下载和删除。
- `ocu-uploaded-skill-preferences` — 可读、已添加和个人禁用分开计算。
- `ocu-skill-registry-api` — 内部清单与个人可用集合一致，下载绑定创建标识与内容摘要。
- `ocu-skill-cache-safety` — 旧清单和旧挂载不得接收重建后的私有内容。
- `ocu-uploaded-skill-ui` — 设置页签退出，旧菜单和标签继续工作。
- `ocu-skill-mention` — 将可用绑定与显式点名去重。
- `webui-workspace-tabs` — 消费入口、合并计数和默认落点。
- `webui-agent-publish-controls` — 智能体卡片与编辑器允许一并发布本人的脚本包。
- `agent-platform-vocabulary` — 更新上传技能的归属和启用术语。

## Impact

WebUI 的技能表、授权、接口、聊天与工作空间界面、测试和操作手册，另有 OCU 的生产 filter、清单生成、缓存、挂载和测试。沿用 Plan 3 命名的 `add_skill_user_install` 迁移。跨仓库事项在 DankerMu/open-webui 跟踪。此次交付规格与工作项，未交付功能或部署。WP4 的召唤准备和 WP8 的成员发布不在本期。

## 分项实施与验证

### #1283 · 数据迁移

- Issue type: feature
- Fixture level: expanded（与上游建议一致，涉及持久化身份和降级）
- Blast radius: 回填错配会改变包的归属，推断添加会改变已有员工的个人选择。
- Selected risk packs: Schema, Auth, Shared state, Resource limits, Legacy compatibility, Rollback, Migration notes
- Evidence floor: [任务 1.1](tasks.md) 的存量库测试、空库往返和仓库后端门禁。

### #1284 · 上传读取

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 遗漏所有者会使私有包对本人不可见，错误放宽会暴露他人私有包。
- Selected risk packs: API, Auth, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 2.1](tasks.md) 及对应门禁。

### #1285 · 原生管理权限

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 任一写入口漏检都会让失去管理资格的人继续更改、授权或删除技能。
- Selected risk packs: API, Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 3.1](tasks.md) 及对应门禁。

### #1289 · 管理员上传事务

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 同名竞争可能覆盖赢家的 ZIP，归属错配或默认授权可能把私人内容泄露给其他用户。
- Selected risk packs: API, Schema, Auth, Concurrency, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 7.1](tasks.md) 及对应门禁。

### #1290 · 上传删除

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 删除后遗漏权限和个人状态会污染同名新包，错误释放名称会让他人接管原有绑定。
- Selected risk packs: API, Auth, Schema, Concurrency, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 8.1](tasks.md) 及对应门禁。

### #1291 · 授权与个人开关

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 删除和重建之间迟到的写入可能恢复旧授权，或把个人关闭记录留给新包。
- Selected risk packs: API, Auth, Concurrency, Error handling, Legacy compatibility, Resource limits, Documentation
- Evidence floor: [任务 9.1](tasks.md) 及对应门禁。

### #1292 · 脚本包可用性

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 内部清单与个人开关不一致会让未添加或已关闭的脚本包进入新沙箱。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 10.1](tasks.md) 及对应门禁。

### #1296 · 脚本包发布

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 整表覆写会丢失并发增撤的具名授权，未经授权的公开或跨代操作会泄露私有包。
- Selected risk packs: API, Auth, Schema, Concurrency, Error handling, Legacy compatibility, Resource limits, Documentation
- Evidence floor: [任务 14.1](tasks.md) 及对应门禁。

### #1299 · 内部注册协议

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 沿用旧权限或只核对名称会使旧清单下载到同名私有新包。
- Selected risk packs: API, Auth, Schema, Concurrency, Resource limits, Legacy compatibility, Error handling, Release, Documentation
- Evidence floor: [任务 17.1](tasks.md) 及对应门禁。

### #1300 · OCU 缓存隔离

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 同名重建后若继续复用旧目录，原读者挂载的目录可能收到新的私有内容。
- Selected risk packs: API, Auth, Schema, File IO, Concurrency, Resource limits, Legacy compatibility, Error handling, Release, Documentation
- Evidence floor: [任务 18.1](tasks.md) 及对应门禁。

### #1301 · OCU 动态技能清单编码

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 未编码的描述可能伪造条目，单个不可表示字符可能使整份清单无法解析。
- Selected risk packs: API, Schema, Resource limits, Legacy compatibility, Error handling, Release, Documentation
- Evidence floor: [任务 19.1](tasks.md) 及对应门禁。

### #1302 · OCU 智能体脚本包绑定

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 把普通模型的元数据或用户伪造的清单当成智能体绑定，会给模型追加错误指令或污染其他会话。
- Selected risk packs: API, Schema, Auth, Shared state, Resource limits, Legacy compatibility, Error handling, Release, Documentation
- Evidence floor: [任务 20.1](tasks.md) 及对应门禁。

### #1303 · OCU 旧挂载隔离验证

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 只检查提示或模拟目录无法证明真实卷源不会接收到同名重建的新内容。
- Selected risk packs: API, Schema, Auth, File IO, Shared state, Legacy compatibility, Error handling
- Evidence floor: [任务 21.1](tasks.md) 及对应门禁。

### #1304 · 固定 OCU 合并版本

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 固定旧提交会让浏览器加载旧过滤器，掩盖清单与生产客户端不兼容。
- Selected risk packs: Config, API, File IO, Error handling, Legacy compatibility, Release, Documentation
- Evidence floor: [任务 22.1](tasks.md) 及对应门禁。

### #1286 · 原生技能授权更新

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 用旧授权列表发布会恢复已撤销的权限或覆盖新增授权。
- Selected risk packs: API, Auth, Schema, Concurrency, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 4.1](tasks.md) 及对应门禁。

### #1287 · 原生内容及公开状态

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 保存内容时覆盖管理员刚撤销的授权或全局停用状态会让技能重新公开或启用。
- Selected risk packs: API, Auth, Schema, Concurrency, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 5.1](tasks.md) 及对应门禁。

### #1288 · 原生技能删除

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 授权与添加分开提交会在删除失败后丢失原数据，也可能让同 ID 新技能继承旧选择。
- Selected risk packs: API, Schema, Auth, Concurrency, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 6.1](tasks.md) 及对应门禁。

### #1293 · 用户下载脚本包

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 只按名称取件或将管理资格当成读权会向无权用户返回私有 ZIP。
- Selected risk packs: API, Auth, File IO, Concurrency, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 11.1](tasks.md) 及对应门禁。

### #1294 · 技能中心合并查询

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 按类别分开计数或分页会漏项，管理资格混入读权限会泄露不可读技能的存在。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 12.1](tasks.md) 及对应门禁。

### #1295 · 个人添加和移除

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 未隔离用户和类别的添加操作会改动他人选择，晚到的请求可能在删除后留下孤儿记录。
- Selected risk packs: API, Auth, Schema, Concurrency, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 13.1](tasks.md) 及对应门禁。

### #1305 · 真实注册表交接验证

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 各自通过的客户端与服务端仍可能在参数、可用性或创建标识上不兼容。
- Selected risk packs: API, Config, Auth, Schema, File IO, Shared state, Legacy compatibility, Error handling, Release
- Evidence floor: [任务 23.1](tasks.md) 及对应门禁。

### #1306 · 员工上传脚本包

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 未授权读取上传体会消耗资源，错误判断所有者可能让其他员工覆盖或接管同名脚本。
- Selected risk packs: API, Auth, File IO, Concurrency, Resource limits, Legacy compatibility, Error handling, Release, Documentation
- Evidence floor: [任务 24.1](tasks.md) 及对应门禁。

### #1297 · 脚本包显示名

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 旧请求可能把别名写到重建包，员工若收到管理项会看见其他人的授权。
- Selected risk packs: API, Auth, Schema, Concurrency, Error handling, Resource limits, Legacy compatibility, Documentation
- Evidence floor: [任务 15.1](tasks.md) 及对应门禁。

### #1298 · 原生技能运行时读取

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 调用者如果继承智能体作者的权限，私有内容可能被注入无权使用它的员工请求。
- Selected risk packs: API, Auth, Shared state, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 16.1](tasks.md) 及对应门禁。

### #1307 · 网关清单隔离验证

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 代理错误放行内部接口或把可下载误当成已启用，都会让回归测试漏掉授权错误。
- Selected risk packs: API, Auth, File IO, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 25.1](tasks.md) 及对应门禁。

### #1308 · 员工发布与个人启用冒烟

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 如果混用管理员和员工会话，或忽略已删除名称的归属，测试会误报授权成功或破坏下轮数据。
- Selected risk packs: API, Auth, File IO, Schema, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 26.1](tasks.md) 及对应门禁。

### #1309 · 原生技能列表批量入口

- Issue type: refactor
- Fixture level: expanded（上游建议 compact，移除实际文件解析和批量下载，且须保障单项与共享编辑器兼容）
- Blast radius: 只移除按钮会遗留文件导入路径，误删共用代码会让创建或单项操作失效。
- Selected risk packs: File IO, Legacy compatibility, Documentation
- Evidence floor: [任务 27.1](tasks.md) 及对应门禁。

### #1310 · 原生条目管理与删除确认

- Issue type: refactor
- Fixture level: expanded（与上游建议一致）
- Blast radius: 错误展示管理操作会误导只读员工，Shift 绕过确认会误删技能，乐观切换失败可能使界面状态失真。
- Selected risk packs: API, Auth, File IO, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 28.1](tasks.md) 及对应门禁。

### #1311 · 技能列表只保留搜索与分页

- Issue type: refactor
- Fixture level: expanded（上游建议 compact，实际涉及共享列表客户端与其他工作区共用的持久化偏好）
- Blast radius: 旧的工作空间偏好可能悄悄过滤技能，删错参数位置则会破坏翻页、页签计数和聊天命令查询。
- Selected risk packs: API, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 29.1](tasks.md) 及对应门禁。

### #1312 · 原生技能的保存和发布意图

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 普通保存若回放旧授权会恢复已撤销的访问，协作者也可能意外重启或公开技能。
- Selected risk packs: API, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 30.1](tasks.md) 及对应门禁。

### #1313 · 技能中心合并列表和卡片

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 混用两类同名键会操作错误条目，迟到的查询会让“我的”显示不属于当前视图的内容。
- Selected risk packs: API, Schema, Auth, Shared state, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 31.1](tasks.md) 及对应门禁。

### #1314 · 已验证员工的技能消费入口

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 入口判定不一致会让员工无处进入技能中心，或让仅可使用技能的人打开管理界面。
- Selected risk packs: Auth, Shared state, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 32.1](tasks.md) 及对应门禁。

### #1315 · 技能页签使用合并总数

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 工作空间初次加载与筛选结果会互相覆盖，导致不同视图的数字不一致或泄露其他用户的总数。
- Selected risk packs: API, Auth, Shared state, Resource limits, Legacy compatibility, Error handling, Documentation
- Evidence floor: [任务 33.1](tasks.md) 及对应门禁。

### #1316 · 个人添加与移除

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 把已添加、默认资格或开关混为一谈会改变本人的有效选择，也可能在同名卡片上写错对象。
- Selected risk packs: API, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 34.1](tasks.md) 及对应门禁。

### #1317 · 下载说明型技能

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 下载若复用列表摘要、覆盖正文或重复写文件头，得到的文件不能复用；失权后仍下载可能暴露旧内容。
- Selected risk packs: API, Auth, Schema, File IO, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 35.1](tasks.md) 及对应门禁。

### #1318 · 下载脚本包原件

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 错用内部接口、显示名或旧会话会越权或下载错误文件。失败响应不能保存为 ZIP。
- Selected risk packs: API, Auth, Schema, File IO, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 36.1](tasks.md) 及对应门禁。

### #1319 · 在中心发布或撤回技能

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 同名两类技能若串写会公开错误对象，回送旧授权会恢复已撤销的访问，误判响应会让开关显示错误状态。
- Selected risk packs: API, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 37.1](tasks.md) 及对应门禁。

### #1320 · 从中心管理定向授权

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 把管理清单并入可读列表会扩大个人访问；错用同名条目、旧会话或失败回执会覆盖授权或显示错误发布状态。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 38.1](tasks.md) 及对应门禁。

### #1321 · 在中心上传和替换脚本包

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 名称由包内元数据决定，上传失败时误报成功或复用旧会话会造成覆盖风险。列表与页签总数必须对应当前用户的可读结果。
- Selected risk packs: API, Auth, Schema, File IO, Resource limits, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 39.1](tasks.md) 及对应门禁。

### #1322 · 在中心编辑脚本包显示名

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 把管理员清单当个人名称来源会暴露不可读标签，迟到的响应可能让历史工具行显示旧名称，失败刷新可能丢掉草稿。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 40.1](tasks.md) 及对应门禁。

### #1323 · 在中心确认删除技能

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 错误确认可能删除同键另一类资源，失效会话或重复操作可能误删，未核实回执会让列表和总数失真。
- Selected risk packs: API, Auth, Schema, File IO, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 41.1](tasks.md) 及对应门禁。

### #1324 · 在卡片管理脚本包个人开关

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 最终不可用可能是未添加，也可能是个人关闭。用可用性反推开关会展示错误偏好，重复写入或旧会话还可能覆盖新选择。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 42.1](tasks.md) 及对应门禁。

### #1325 · 按可用集合展示原生功能菜单

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 误用可读清单会把尚未添加或已停用的技能交给手选。以不完整搜索结果清理选择可能误删手选或干扰绑定。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 43.1](tasks.md) 及对应门禁。

### #1326 · 按可用集合筛选美元符号提及

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 提及若仍按可读集合检索，会提供未添加技能。迟到结果或错误标识会插入其他技能或破坏已有标记。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 44.1](tasks.md) 及对应门禁。

### #1327 · 让斜杠菜单区分两类可用项

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 异步加载或过滤若让键盘索引与屏幕不一致，可能插入另一类同名技能。手选范围不能用于清除历史标签。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 45.1](tasks.md) 及对应门禁。

### #1328 · 按测试用户提供可控技能清单

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 共用聊天标识或复用上轮测试数据会串用户，格式与真实清单不符会让绑定用例失真。
- Selected risk packs: API, Config, Schema, Auth, File IO, Resource limits, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 46.1](tasks.md) 及对应门禁。

### #1329 · 区分受控模型收到的技能来源和次数

- Issue type: test
- Fixture level: expanded（与上游建议一致）
- Blast radius: 若把用户转述、原生清单或包路径误认成真实指令，浏览器测试会误报绑定成功。回显自由文本还可能泄露请求。
- Selected risk packs: API, Schema, Auth, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 47.1](tasks.md) 及对应门禁。

### #1330 · 保持草稿与默认技能选择一致

- Issue type: feature
- Fixture level: expanded（与上游建议一致）
- Blast radius: 默认、草稿和发送状态不同步会重新携带已移除、失权或停用的手选技能，也可能意外取消智能体独立绑定。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 48.1](tasks.md) 及对应门禁。

### #1331 · 管理员在技能中心验收脚本包操作

- Issue type: test
- Fixture level: compact（与上游建议一致。只迁移现有浏览器验收，沿用共享设计和 `ocu-uploaded-skill-ui` 规格，不新增设计）
- Blast radius: 旧页签可能掩盖中心入口缺失、授权回显不准、失败写入误报成功或清理遗漏。
- Selected risk packs: API, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 49.1](tasks.md) 及对应门禁。

### #1332 · 在技能中心验收个人开关和显示名

- Issue type: test
- Fixture level: compact（与上游建议一致。只迁移既有浏览器验收，沿用共享设计和两份脚本包规格，无新增设计）
- Blast radius: 旧设置可能掩盖中心开关重复提交、重开状态与实际可用性不同或中英文名称显示不全。
- Selected risk packs: API, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 50.1](tasks.md) 及对应门禁。

### #1333 · 撤除管理员设置中的工作区 Skills

- Issue type: refactor
- Fixture level: expanded（与上游建议一致，设置是共享入口，涉及管理员与员工的可见范围）
- Blast radius: 遗留注册或深链接可能触发管理请求，误删共用控件会破坏技能中心或个人偏好。
- Selected risk packs: API, Config, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 51.1](tasks.md) 及对应门禁。

### #1334 · 个人脚本包偏好只在技能中心设置

- Issue type: refactor
- Fixture level: expanded（与上游建议一致，设置是共享入口，涉及已批准的项目约束）
- Blast radius: 旧链接或搜索可能误触发读取，删除个人容器也可能误删中心开关、聊天筛选或错误地放宽设置行数预算。
- Selected risk packs: API, Config, Auth, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 52.1](tasks.md) 及对应门禁。

### #1335 · 智能体选择全部可读的原生技能

- Issue type: feature
- Fixture level: expanded（与上游建议一致，智能体与大模型共用编辑入口，绑定涉及读权限和持久化）
- Blast radius: 用个人可用集合过滤会隐藏合法绑定。列表失败、失权或分页时重建选中项可能丢失原 ID，也可能错误改变大模型设置。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 53.1](tasks.md) 及对应门禁。

### #1336 · 智能体按英文名绑定脚本包

- Issue type: feature
- Fixture level: expanded（与上游建议一致，智能体与大模型共用入口，跨页选择会持久化）
- Blast radius: 用展示名或当前页代替存量键会损坏绑定，混用两类同名技能会误改原生选择或个人偏好。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 54.1](tasks.md) 及对应门禁。

### #1337 · 保护不可用的存量脚本包绑定

- Issue type: feature
- Fixture level: expanded（与上游建议一致，涉及绑定兼容、读权限及发布拒绝）
- Blast radius: 把加载失败当作失权会误导编辑者，按清单重建键会丢失绑定，使用私有详情或其他类型的同名记录会泄露或错报依赖。
- Selected risk packs: API, Auth, Schema, Shared state, Resource limits, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 55.1](tasks.md) 及对应门禁。

### #1338 · 一并发布原生技能时只更新公开状态

- Issue type: bugfix
- Fixture level: expanded（与上游建议一致，发布步骤会改变共享授权）
- Blast radius: 回写旧授权列表会恢复已撤销的访问权或丢弃新授权。错认回执会导致提前重试智能体。
- Selected risk packs: API, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 56.1](tasks.md) 及对应门禁。

### #1339 · 一并发布本人拥有的脚本包

- Issue type: feature
- Fixture level: expanded（与上游建议一致，发布授权与多步失败状态）
- Blast radius: 同名依赖若混选会公开错误资源，错误回执、超出权限或关闭后继续执行会误发写入。
- Selected risk packs: API, Config, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 57.1](tasks.md) 及对应门禁。

### #1340 · 验证智能体三处发布与授权读回

- Issue type: test
- Fixture level: expanded（与上游建议一致，真实员工、发布授权及并发写入）
- Blast radius: 仅检查弹窗或成功状态码会漏掉重试丢键、覆盖定向授权和错误公开其他依赖。
- Selected risk packs: API, Config, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 58.1](tasks.md) 及对应门禁。

### #1341 · 从真实保存到测试模型接收

- Issue type: test
- Fixture level: expanded（与上游建议一致，跨仓过滤、两名用户与请求归属）
- Blast radius: 只查绑定或发送参数会漏掉实际注入缺失、重复指令和跨用户误用。混淆测试输入与实际挂载会夸大验证范围。
- Selected risk packs: API, Config, Auth, Schema, Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [任务 59.1](tasks.md) 及对应门禁。
