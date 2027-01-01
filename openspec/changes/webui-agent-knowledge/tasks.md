# Plan 3 WP4 · 实施任务

每组对应一个小 PR。前置编号只表明交付依赖，互不依赖的组可并行，同文件合并前重新核对。基准行为指本组尚未实施时。每组都含对应回归证据，先红后绿。验收命令证明本组的行为；另按 AGENTS.md 补齐适用的 lint、覆盖、类型、关键路径审核、冒烟、UI 截图及控制台、文档和决策检查。每次 UI 变更同步英文键与中文翻译并执行 make verify-ui。非平凡决策随实现记录。不得用跳过用例代替证据。

下游改动以行为边界为准。继承文件的必要接入点包括模型读写与注册、文件授权、用户删除、utils/middleware.py、utils/tools.py、tools/builtin.py、tools/knowledge_fs.py、retrieval/utils.py、ModelEditor、AgentBindings、AgentCard、AgentCenter、ModelItem、Selector 和 ModelSelector。按组就地接入，新逻辑进独立模块，超限文件不增长。覆盖基准为 design.md 的 Sketch seams under test。触及权限、共享状态和文件操作时需失败、并发和回滚证据。始终在隔离测试栈运行。

## 1. [webui] 建立个人配置表

- 模块：迁移
- 前置：无
- 契约：D2 · webui-agent-knowledge-config
- 当前：没有个人选择的存储位置。
- 排除：配置接口。

- [x] 1.1 交付计划指定的 add_agent_knowledge_config 正逆迁移及真实迁移测试，另执行 make db-verify 往返门禁。用 `make test-backend` 验证。

验收：在隔离库升到前一版本写入业务哨兵行，再升级检查列、复合主键、反查索引、同组合重复插入被拒和不同组合独立；降级重升后哨兵行值不变。

Suggested fixture level: expanded - 迁移和逆向验证构成同一版本。

Minimal mergeable slice: atomic: 迁移和逆向验证构成同一版本。

**#1440 验证范围**（仅 1.1）

- 选用 Schema、Shared state。真实迁移后反射 D2 的四列、类型、非空、主键顺序和智能体非唯一索引。检查空数组与多项顺序、时间、空值拒绝、重复组合拒绝、同用户不同智能体及同智能体不同用户并存。
- 选用 Legacy compatibility、Rollback。父版本写入用户、模型和授权，比较往返前后的行值、表集合和版本号。对 SQLite 建索引和降级中断注入故障，验证没有部分提交且重试成功。使用隔离库执行 `make test-backend`，另以 `make db-verify` 验证空库往返。
- 选用 Migration notes。决策记录说明降级数据损失和恢复条件。执行 `make doc-gate`、`make decisions-verify`；后端另跑 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`。
- 未选 Public API / CLI、Auth、Config、File IO、Resource limits、Release。没有新入口、授权判断、文件操作、存量扫描、依赖或部署改动。仅验证授权行保持原样。并发写入和生命周期由后续任务处理。

## 2. [webui] 隔离智能体模式与全局默认值

- 模块：模型默认值
- 前置：无
- 契约：D1 · webui-agent-center
- 当前：默认值排除名单缺少 knowledgeMode。
- 排除：发布判定。

- [x] 2.1 在模型默认合并处排除该键，保留显式模式与其他默认项。用 `make test-backend` 验证。

验收：默认 user 不能把未设模式的智能体变成自配，显式值不变，普通大模型兼容。

Suggested fixture level: compact - 局部默认值合并规则。

Minimal mergeable slice: atomic: 同一合并函数的正反例。

**#1441 验证范围**（仅 2.1）

- 选用 Public API、Shared state、Config、Legacy compatibility。分别以 GET /api/models 和 GET /api/v1/models 的真实响应及同次请求后的 app.state.MODELS 验证全局默认 user 不会填入未设模式的智能体，显式 bundled 和 user 遇到相反默认时均保留。普通大模型继续采用默认值，智能体已有绑定隔离和无关默认项保持不变。运行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`。
- 未选 Schema、Auth、File IO、Resource limits、Rollback、Release、Migration notes。只扩展现有键排除规则，沿用列表结构和配置来源，不改权限、持久化、缓存生命周期、文件、资源限制、依赖、发布判定或迁移。

## 3. [webui] 阻断残留作者绑定授予文件读权

- 模块：文件授权
- 前置：无
- 契约：D1 · webui-agent-publish-rules
- 当前：模型文件反查会命中所有直接文件。
- 排除：修改文件原件。

- [x] 3.1 反查时忽略精确自配智能体的全部遗留附件。用 `make test-backend` 验证。

验收：仅凭残留绑定不能读，另有合法授权仍能读；随附、异常模式和个人选择均不扩大授权。

Suggested fixture level: expanded - 反查谓词必须覆盖各授权分支。

Minimal mergeable slice: atomic: 反查谓词必须覆盖各授权分支。

**#1442 验证范围**（仅 3.1）

- 选用 Auth、Public API、Error handling。用真实测试库和会话验证多份残留文件，包括智能体所有者读取他人文件、按人、组和公开分享、文件与智能体同主时的分享写权。仅有残留或个人选择时读写判定为否，文件读取返回 404 且不泄露内容，未登录仍为 401。文件所有者及独立合法读权仍可读到原内容。
- 选用 Shared state、Legacy compatibility。同一文件同时挂在自配和随附智能体，分别核对有无随附授权的用户，撤销独立授权后恢复拒绝。核对显式 bundled、缺省、大小写或空白不符、非字符串及普通大模型，保持原直接文件匹配和写权限制。并发读取不串权，拒绝前后原件和授权不变，反查无写事务需要回滚。
- 选用 Documentation。记录授权边界与回退风险。运行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。文件授权矩阵由后端回归证明，冒烟只验证已有流程。
- 未选 Config、File IO、Schema、Resource limits、Release。沿用现有查询范围和接口结构，不改变文件存取、表结构、配置、依赖或部署。

## 4. [webui] 隔离自配残留并默认关闭越界读取

- 模块：模型读取
- 前置：2
- 契约：D1,D3 · webui-agent-publish-rules、webui-agent-knowledge-runtime
- 当前：普通模型转换可能带出作者资料。
- 排除：改动已有授权。

- [x] 4.1 在自配读取投影去掉旧绑定的同一切片，按实际身份先限制空范围。统一模型详情、列表、导出、冷热缓存；自配未受控的全库工具、文件、笔记含编辑读取、历史标签和累计附件默认关闭。用 `make test-backend` 验证。

验收：旧 user+A 仅用户还可读 B，两种 KB 开关、冷热缓存均不读 A 或 B、不注入历史附件，列表不泄露，随附和普通大模型不变。

Suggested fixture level: expanded - 去掉绑定会触发全库回退，读投影与默认拒绝缺一不可。

Minimal mergeable slice: atomic: 去掉绑定会触发全库回退，读投影与默认拒绝缺一不可。

**#1443 验证范围**（仅 4.1）

- 选用 Public API、Shared state。旧自配智能体残留作者资料 A，详情、工作空间列表、导出、两个聊天模型列表及注册表不带 A。首次加载、命中和刷新后均要验证，读后原记录和无关字段保留。
- 选用 Auth、Error handling。用户另可读未选的 B。即使请求声称随附、缓存过期或经 arena 选中自配，传统检索、过滤器参数和原生提示均不得带回资料。核对两种 KB 开关下实际装配的工具，知识库、聊天文件、独立笔记及笔记聊天编辑读取均不可调用，不能读写 A 或 B。历史附件及累计 files 不生成标签、地址或正文，保留文字。模式核验失败不得开放读取。
- 选用 Legacy compatibility。缺省、异常、随附及带 user 的普通大模型保留原绑定或原有空绑定行为。用 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke` 和文档门禁验证。
- 未选 Config、File IO、Schema、Resource limits、Release、Migration notes。沿用现有开关和字段，不改文件操作、数据结构、配额、依赖、部署或迁移。

## 5. [webui] 区分智能体重建和普通编辑

- 模块：智能体身份
- 前置：无
- 契约：D6 · webui-agent-knowledge-config
- 当前：模型 ID 可复用且创建时间仅精确到秒。
- 排除：配置内容。

- [x] 5.1 按 D6 维护服务端身份代际，保护新建、更新、导入和同步，拒绝客户端控制版本。用 `make test-backend` 验证。

验收：同秒同 ID 重建、换主和大模型转智能体产生新身份，旧行稳定，普通修改及同主同步保留，导入不能伪造。

Suggested fixture level: expanded - 代际必须在所有模型写入者间一致。

Minimal mergeable slice: atomic: 代际必须在所有模型写入者间一致。

**#1444 验证范围**（仅 5.1）

- 选用 Public API、Schema、Auth。通过模型创建、更新、导入新行和覆盖旧行、管理员同步提交伪造或复制的 meta 代际，核对真实存储与对外响应。新身份由服务端生成，同身份忽略外来值，客户端不能指定所有者或通过导出复制身份。保留未授权写入拒绝、授权与发布校验。
- 选用 Shared state、Legacy compatibility。固定同秒删除再建、换主、普通大模型转智能体均换代。旧行重复读取、普通编辑、模式往返、启停及同主同步保持身份。核对并发或过期快照下的更新和同步，旧代际不能覆盖新值，其他字段沿用既有规则。
- 选用 Error handling、Documentation。用隔离库验证同步及授权写入失败时行与代际一起回滚。记录代际来源、旧行兼容和回退风险。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟只证明原有流程。
- 未选 Config、File IO、Resource limits、Release。沿用已有模型 JSON 和写入入口，不改部署配置、文件操作、资源上限、依赖或数据库结构。个人配置与条件请求由后续任务处理。

## 6. [webui] 随智能体身份清理个人选择

- 模块：模型生命周期
- 前置：1,5
- 契约：D2 · webui-agent-knowledge-config
- 当前：模型删除和变更未关联个人选择。
- 排除：删除资料原件。

- [x] 6.1 在模型事务内清理单删、全删、同步移除、换主和转大模型的选择，复用同一身份判定。用 `make test-backend` 验证。

验收：导入、更新和同步覆盖保留及清除，回滚不丢记录，随附往返、停用和无关行保留。

Suggested fixture level: expanded - 清理须与模型身份转换同事务。

Minimal mergeable slice: atomic: 清理须与模型身份转换同事务。

**#1445 验证范围**（仅 6.1）

- 选用 Public API、Auth。通过更新与导入覆盖同主编辑和转大模型，前者保留、后者清除。导入新建及单删后同 ID 重建不继承旧选择。拒绝的写入不改选择，授权和发布规则不变。
- 选用 Shared state、Legacy compatibility。为两个使用者和多个智能体预置选择。单删、全删、同步移除、换主和转大模型各自清除目标下所有人的记录，原件和无关行不变。无选择也能删除。同主换基础大模型、随附往返、停用再启用、旧行编辑及同身份同步保留原值。重复已有 ID 的同步按最终身份验证保留与清除。
- 选用 Error handling、Documentation。隔离库执行全删和同步，注入删除和身份变更的事务故障，独立读回模型、授权和选择均为原值。记录清理边界和回退风险。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟只验证原有流程。
- 未选 Schema、Config、File IO、Resource limits、Release。复用已有表和索引，仅删除选择行，不改字段、配置、文件、资源上限、依赖或部署。

## 7. [webui] 在注销账号时清理其个人选择

- 模块：账号生命周期
- 前置：1
- 契约：D2 · webui-agent-knowledge-config
- 当前：删除用户未处理个人配置。
- 排除：模型删除。

- [x] 7.1 账号删除事务清除以该账号为使用者的记录。用 `make test-backend` 验证。

验收：失败回滚、重试、多人同智能体下只移除目标账号的选择。

Suggested fixture level: expanded - 用户行与配置须一起提交。

Minimal mergeable slice: atomic: 用户行与配置须一起提交。

**#1446 验证范围**（仅 7.1，对应 `A user is removed`）

- 选用 Public API、Auth。管理员删除目标账号返回 200 和 true，SCIM 删除成功返回 204。核对未授权、禁止自删和 SCIM 目标不存在等拒绝路径，用户和选择不变。
- 选用 Shared state、Legacy compatibility。甲为多个智能体保存选择，乙也为甲使用的智能体保存选择。删除甲后独立读回，甲的用户行与全部选择消失，乙的内容和时间不变。无配置账号可删除，同 ID 重建不继承选择。
- 选用 Error handling、Documentation。聊天删除失败时保留用户和配置。在用户与配置删除事务中注入故障，验证两者均回滚，解除故障后可重试成功。记录事务边界和回退风险。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟只验证原有流程。
- 未选 Schema、Config、File IO、Resource limits、Release。沿用复合主键和现有删除入口，不改字段、开关、文件、配额、依赖或部署。

## 8. [webui] 读取本人的有效资料和失效计数

- 模块：本人配置读取
- 前置：3,4,6,7
- 契约：D2,D6 · webui-agent-knowledge-config
- 当前：现有模型列表只提供作者定义。
- 排除：配置写入。

- [x] 8.1 在 agents 路由注册 GET，按 D2 和 D6 返回 ETag、三类可读名称及匿名失效计数，复用资源读权。用 `make test-backend` 验证。

验收：真实会话验证 401/404/409、空值、特殊 ID、本人或组授权、管理员及笔记功能、撤权恢复、读取故障和隔离，不因读取改写配置。

Suggested fixture level: expanded - 读接口必须同时约束身份、对象和响应脱敏。

Minimal mergeable slice: atomic: 读接口必须同时约束身份、对象和响应脱敏。

**#1447 验证范围**（仅 8.1，对应 D2、D6 的 GET）

- 选用 Public API、Auth。真实会话请求 `GET /api/v1/agents/{id}/knowledge`，未登录及未验证返回 401，缺失、无权、停用及普通大模型返回 404，可读启用但随附、缺省或未知模式返回 409。目标仅有读权即可，验证所有者、按人、按组、公开及管理员路径。一次编码的斜杠、空格、百分号、中文和 256 字符 ID 命中原目标。
- 选用 Schema、Legacy compatibility。无行和空数组均返回 200、空列表和零计数。三类同 ID 引用按保存顺序只返回 `type,id,name` 和总 `unavailable_count`，名称取自当前原件。成功均带不透明 ETag，旧行稳定，同身份编辑或模式往返不变，同 ID 重建后不同。
- 选用 Shared state、Error handling。多人交替或并发读取同一目标、同人读取不同目标均独立，作者或管理员不能代读。撤销组授权、删除、文件未处理成功或失去笔记功能时，部分及全部失效只报数量，恢复后按原序重现。配置或授权读取故障明确失败，不返回空值、部分结果或缓存。独立查库确认行、引用和时间不变。
- 选用 Documentation。记录读权、失效与回退边界。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟只验证既有流程。
- 未选 Config、File IO、Resource limits、Release。沿用既有开关和 ID 边界，仅读取已选资料的元数据和权限，不接触文件字节、不新增搜索、配额、依赖或部署配置。

## 9. [webui] 原子替换或清空个人选择

- 模块：本人配置写入
- 前置：8
- 契约：D2,D6 · webui-agent-knowledge-config
- 当前：本人选择还不能写入。
- 排除：上传新文件。

- [x] 9.1 提供严格 PUT，使用同一资格解析，事务内验证版本和完整选择，按类型与 ID 去重。用 `make test-backend` 验证。

验收：验证 401/403/404/409/412/422/428 与成功回包，越权或未处理文件整组拒绝，重存和清空不复活旧项，失败回滚，并发删除或换主不串写。

Suggested fixture level: expanded - 整组授权与持久化不可拆开。

Minimal mergeable slice: atomic: 整组授权与持久化不可拆开。

**#1448 验证范围**（仅 9.1，对应 D2、D6 的 PUT）

- 选用 Public API、Auth。真实会话请求 `PUT /api/v1/agents/{id}/knowledge`，覆盖一次编码的斜杠、空格、百分号、中文及 256 字符 ID。未登录或未验证返回 401，缺失、无权、停用或大模型返回 404，非自配返回 409，之后才检查 If-Match，缺少返回 428，过期或不匹配返回 412。只有读权也可保存，作者与管理员不能代写。
- 选用 Schema、Legacy compatibility。缺列表、null、非数组、非法类型、空或全空白及非字符串 ID、顶层或条目多余字段均返回 422。用 GET 的 ETag 提交同 ID 三类及重复项，200 按二元组首次顺序返回当前 `type,id,name` 与零失效数，库内仅存有序 `type,id` 和服务端更新时间。重试、普通编辑和模式往返不改变身份。
- 选用 Auth、Error handling。混入不存在、失权、未处理成功文件或缺笔记功能的引用均统一 403，不回显私有信息。授权查询和写入故障须报错，独立读回旧值与时间不变，重试可成功。撤权后只重存有效项或提交空数组，恢复授权后旧项不复活，原件、授权和其他人、其他智能体的选择不变。
- 选用 Shared state。以独立事务交错 PUT 与删除、同 ID 重建或换主，验证旧身份无残留、迟到的旧版本不能串写。并发保存同一身份只保留最后一次成功的完整选择，验证首次写入与覆盖。
- 选用 Documentation。记录整组替换、身份条件和回退边界。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟仅覆盖既有流程。
- 未选 Config、File IO、Resource limits、Release。沿用现有配置和 ID 边界，只核验所选原件的元数据和读权，不操作文件字节，不增加搜索、配额、依赖或部署配置。

## 10. [webui] 仅在可安全撤销时开放个人暂存上传

- 模块：个人上传与撤销
- 前置：9
- 契约：D4,D6 · webui-agent-knowledge-config
- 当前：通用上传没有按准备操作隔离。
- 排除：资料绑定。

- [x] 10.1 同批交付 D4 单文件 POST 与回执及无回执两种 DELETE，隔离私有暂存、处理索引，按聊天权限、原身份和幂等键串行处理取消、迟到与重放。用 `make test-backend` 验证。

验收：真实隔离存储验证格式大小、处理失败、跨人、权限和版本、同键重取与冲突；丢响应后撤权或重建仍能取消，取消先到不复活，孤立字节与索引消失，来源不明或被引用不删，重复取消安全。

Suggested fixture level: expanded - 首次接受文件时就须能安全撤销，通用删除会移除已有引用。

Minimal mergeable slice: atomic: 首次接受文件时就须能安全撤销，通用删除会移除已有引用。

**#1449 验证范围**（仅 10.1，对应 D4、D6 的上传与撤销）

- 选用 Public API、Auth、Schema。真实会话访问含斜杠等字符的目标，三个入口未验证均返回 401。POST 对不可见、停用、非智能体或缺失目标返回 404，非自配返回 409，之后才验 If-Match，缺少返回 428，过期返回 412。无聊天上传权限返回 403。POST 与无回执 DELETE 缺失或空白 Idempotency-Key 返回 422，后者缺少原 If-Match 返回 428。拒绝不改变资料与选择。
- 选用 File IO、Resource limits、Legacy compatibility。真实隔离存储验证单文件、允许格式、大小上限及超限、空文件、非法格式、多文件和处理失败。成功仅回 `file_id,receipt`，实查原件与处理索引。路径输入不能越界。通用文件读取、搜索和已有 PUT 不接受暂存 ID，普通文件及已有配置保持原样。
- 选用 Shared state。同人同目标同代同键同内容并发或重试只得一份和原回执，换内容返回 409。取消先到或处理中到达，迟到和重放 POST 均返回 409，未引用的字节和索引清除。上传期间换代不得向新身份发布。
- 选用 Auth、Error handling。丢响应后即使撤权、停用、删除、换主或同 ID 重建，本人仍可用原版本和键撤销，持回执亦可撤销。交替重复取消安全。跨人、跨目标、伪造回执、仅给文件 ID 均不能泄密或误删，新身份同键不受影响。已转正、被引用或来源不明时保留，无法核实或处理失败不能冒充成功，失败后可重试。
- 选用 Documentation。记录隔离、撤销和回退边界。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`，冒烟只证明既有流程。
- 未选 Config、Release。仅沿用现有权限和文件配置，不改部署、依赖或迁移。

## 11. [webui] 验证暂存清理失败后可恢复

- 模块：撤销故障注入
- 前置：10
- 契约：D4 · webui-agent-knowledge-config
- 当前：正常取消用例无法证明半途故障恢复。
- 排除：新增上传功能。

- [x] 11.1 通过隔离存储故障注入，验证撤销标记写入后存储和索引清理部分失败的恢复行为，不新增接口。用 `make test-backend` 验证。

验收：分别在原件、索引清理时中断，错误可见；重新发起任一形式的取消仅补足原目标清理，不复活已取消操作，不动新身份同键文件。

Suggested fixture level: expanded - 清理中断与重试需在同一暂存操作观测。

Minimal mergeable slice: atomic: 清理中断与重试需在同一暂存操作观测。

**#1450 验证范围**（仅 11.1）

- 选用 Public API、File IO、Error handling。本人成功上传后，分别在撤销标记已写入、即将删除原件或索引时注入存储错误。DELETE 返回 500，不泄露内部错误。两次分别验证原件与索引都在、只剩索引，原记录和标记均保留。原身份仍有效时重放同键同内容 POST 返回 409，残留不变。
- 选用 Auth、Shared state、Legacy compatibility。对每处故障分别用原回执、原 If-Match 与 Idempotency-Key 重试，覆盖两种入口交替使用。同 ID 重建后先以新版本同键上传不同内容。重试旧操作返回 204，旧暂存目录消失，撤销标记仍在。重复取消安全，新原件、索引与记录保持原样，重放新操作仍返回原文件 ID 和回执。
- 选用 Documentation。记录故障注入位置和证明边界。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、Schema、Resource limits、Release。沿用既有配置、记录格式与上传限制，不改表、依赖或部署。

## 12. [webui] 让暂存文件随配置一起转正

- 模块：文件提交
- 前置：10
- 契约：D4 · webui-agent-knowledge-config
- 当前：仅已有文件可进入配置。
- 排除：普通文件上传。

- [x] 12.1 扩展 PUT 识别本人本目标已完成的暂存 ID，按 D4 串行协调绑定与撤销，原子发布个人文件和选择。用 `make test-backend` 验证。

验收：交错取消与保存两个胜序、失败重试、响应丢失、解绑后旧回执、跨成员 ID 混用均无误删或部分绑定。

Suggested fixture level: expanded - 转正、事务和失效回执必须共用提交点。

Minimal mergeable slice: atomic: 转正、事务和失效回执必须共用提交点。

**#1451 验证范围**（仅 12.1）

- 选用 Public API、Schema、Legacy compatibility。用真实 POST 得到的 file_id 和当前 If-Match 提交含重复暂存项及已有资料的 PUT。200 与 GET 均按首次顺序返回当前名称、零失效数，库中仅存有序引用。忽略 PUT 响应再读、重试，仍只有一份本人已完成的普通文件。解绑后可按既有读权在其他成员复用。
- 选用 Auth、File IO、Resource limits。未提交时通用文件不可见。混入他人、其他成员、旧代、未完成或已取消的暂存 ID 整组 403，无私有详情，旧版本仍拒绝为 412。原件与处理结果按服务端来源核实，损坏或来源不明不得发布。重复引用不重复处理，保留既有上传限制与条件写入拒绝矩阵。
- 选用 Shared state、Error handling。交错 PUT 与按回执、按原版本和键撤销。撤销先成功则不能绑定，保存先成功则两种旧凭据在解绑前后均不能删除已提交原件。多文件写入中途或提交失败要明确报错，查库和存储确认无部分发布、旧选择不变，原 ID 无须重传即可重试。
- 选用 Documentation。记录提交、恢复与回退边界。执行 `make test-backend`、`make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。冒烟只证明既有流程。
- 未选 Config、Release。沿用现有配置、存储和依赖，不改部署或迁移。

## 13. [webui] 让自配请求先进入受限状态

- 模块：请求资料解析
- 前置：8
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：空绑定默认暴露全库工具。
- 排除：逐工具支持。

- [x] 13.1 在实际模型选定后按调用人解析，隔离请求副本和空范围。延续第4组对未约束分支的默认关闭，含累计 files 和 add_file_context 历史注入。用 `make test-backend` 验证。

验收：双用户并行、arena、客户端伪造、缓存、旧聊天重试和权限故障均不回退作者或全库，模型定义不被修改，随附和大模型不变。

Suggested fixture level: expanded - 切换资料源时必须同时关住现有宽读取入口。

Minimal mergeable slice: atomic: 切换资料源时必须同时关住现有宽读取入口。

**#1452 验证范围**（仅 13.1）

- 选用 Public API、Shared state。用 `make test-backend` 覆盖聊天请求与过滤器入参。两人并行调用同一自配智能体，各自只见所选库 A 或笔记 B，均不见残留作者文件 C。同一人并行调用随附与自配、arena 选中自配、伪造调用人或模型字段、冷热缓存及刷新均按实际身份解析。请求后注册表、列表和存储定义不含个人选择，原始绑定不变。
- 选用 Auth、Error handling。旧聊天改选后重试只取新选择。文件失效、笔记失权只排除失效项，恢复后重新可用。未配、清空或全部失效仍可受限对话。注入配置或授权查询故障，须在过滤器与检索前失败，不复用旧结果、不改选择。
- 选用 Legacy compatibility。核对 legacy 与 native、两种 KB 开关，空与非空自配均不从累计 files、历史标签、文件夹或未约束工具取资料，保留历史文字和无关工具。缺省、异常、随附及带 user 的大模型保持原绑定和空绑定行为，不读个人配置。
- 选用 Documentation。决策记录说明受限空集与后续放行条件。执行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Resource limits、Release、Migration notes。复用开关与引用结构，不改文件操作、配额、依赖、部署或迁移。

## 14. [webui] 统一有效选择和本轮明确资料

- 模块：检索输入
- 前置：13
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：本轮文件和文件夹在不同阶段汇合。
- 排除：工具分组。

- [x] 14.1 按 D3 合并、重验并去重，区分当前 user_message 明确附件与历史累计 files，当前文件夹沿原授权。旧聊天重试按正在回答的那条用户消息取输入，无法证明来源时排除累计项。用 `make test-backend` 验证。

验收：传统检索实际请求用三类引用，第二轮不再注入旧 F，明确重新附加且可读才生效；伪造集合名无效，空选择保留合法附件与文件夹。

Suggested fixture level: expanded - 同一请求的资料集合需一次定界。

Minimal mergeable slice: atomic: 同一请求的资料集合需一次定界。

**#1453 验证范围**（仅 14.1）

- 选用 Public API、Shared state。用 `make test-backend` 让真实聊天处理进入传统检索，核对知识库、文件、笔记三类实参和来源。个人选择与明确附件、当前文件夹重复时同类同 ID 只查一次，异类同 ID 不误删。空选择仍能用合法附件与文件夹。并行请求、持久化选择、模型缓存和聊天历史不被本次合并改写。
- 选用 Auth、Error handling。覆盖文件夹允许、拒绝和失权，不能以请求字段替换已保存聊天的归属。不可读、未处理、格式错误及伪造集合或正文不进入检索。权限查询异常不复用旧结果、不回退全库。全部无效仍可受限对话。
- 选用 Legacy compatibility。第一轮附 F，第二轮只发文字且累计仍有 F，检索、来源和新注入内容均无 F，历史文字保留。重试第一轮按该消息重验，明确重附仅在可读时生效。覆盖无法确认来源、临时聊天和无聊天记录的直接请求。核对随附及大模型、未开放的原生入口和检索开关。
- 选用 Documentation。决策记录说明本轮附件的判据和文件夹授权链。执行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Resource limits、Release、Migration notes。复用已有引用和读取路径，不改配置、文件操作、持久化结构、资源限额、依赖、部署或迁移。

## 15. [webui] 限定知识提示和库内检索

- 模块：原生知识工具
- 前置：14
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：空列表会启用所有库搜索。
- 排除：文件系统命令。

- [x] 15.1 统一原生 attached_knowledge 与 add_file_context 的 attached_files 和最终正文，限制列表、搜索、语义查询及来源，空集禁用全库发现。用 `make test-backend` 验证。

验收：可读 A、B 只选 A，直接查询 B 或无目标均不泄露，分页、来源和开关正确；两轮聊天不重注入旧附件，重附需有权。用两个账号从真实请求装配后调用本组工具，覆盖选中、未选可读目标与空集。

Suggested fixture level: expanded - 提示和查询必须传递同一允许集。

Minimal mergeable slice: atomic: 提示和查询必须传递同一允许集。

**#1454 验证范围**（仅 15.1）

- 选用 Public API、Auth、Shared state。用 `make test-backend` 从同一自配智能体的两个账号并行装配真实请求再调用工具。均可读 A、B，分别只选 A 或 B，核对知识标签、列表、文件名搜索、正文匹配、语义查询和来源。指定未选库或文件不能获得详情，省略目标只返回本人的范围。空集无全库发现或查询，单文件不扩库，笔记及合法文件夹资料按类别生效，不串改共享模型。
- 选用 Resource limits、Error handling。覆盖先限定再分页、计数与边界、过期或错位的向量结果及读取失败。不返回范围外片段、名称或来源，不以失败回退全库。
- 选用 Legacy compatibility。核对本轮附件 F 的 `attached_files` 和最终正文，下一轮仅文字即使累计仍含 F 也无新注入和来源，重附按当次读权决定。覆盖知识与内置工具开关、两种 ENABLE_KB_EXEC 分支、随附及大模型原路径，未接入的读取组继续关闭。
- 选用 Documentation。决策记录说明受限空集、工具分组与来源约束。执行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Release、Migration notes。沿用开关、存储、已有读接口和工具参数，不改文件操作、依赖、部署和迁移。

## 16. [webui] 限定知识文件系统命令

- 模块：知识文件系统
- 前置：14
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：kb_exec 有独立的目录解析逻辑。
- 排除：普通知识工具查询。

- [x] 16.1 在开启知识文件系统时按 D3 限定目录、命令、路径和名称解析，拒绝范围外读取。用 `make test-backend` 验证。

验收：目录、子目录、名称、ID、路径和空范围无法发现未选文件，选中整库与单文件结果不同，开关关闭不引入命令。用两个账号从真实请求装配后调用本组工具，覆盖选中、未选可读目标与空集。

Suggested fixture level: expanded - 目录解析和文件打开必须遵守同一边界。

Minimal mergeable slice: atomic: 目录解析和文件打开必须遵守同一边界。

**#1455 验证范围**（仅 16.1）

- 选用 Public API、Auth、Shared state。用 `make test-backend` 从两个账号并行请求同一自配智能体，调用实际装配的工具。两人都能读 A、B，各选一个，命令只见本人范围。伪造绑定参数、清空选择、只选笔记或跨请求复用共享模型不能开放其他资料。
- 选用 File IO、Resource limits。用根目录、子目录、平铺、树、递归查找、匹配及管道核对名称、计数和片段。按 ID、名称、路径读正文和元数据，只选 F 不得读同库 G，选整库可读两者，共有文件不扩库。同名候选先过滤，拒绝目标不打开正文，保留输出上限。
- 选用 Error handling、Legacy compatibility。读取故障不泄露私有错误或放宽范围，恢复后可重试。关闭 ENABLE_KB_EXEC、知识或内置工具时不引入命令。随附和普通模型保留原行为。
- 选用 Documentation。决策记录说明装配与文件打开的共同约束。执行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、Schema、Release、Migration notes。沿用开关、命令参数与只读数据模型，没有持久化、迁移、依赖和部署变更。

## 17. [webui] 约束按 ID 读取和聊天文件工具

- 模块：文件读取
- 前置：14
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：同一个文件可通过不同工具读取。
- 排除：笔记工具。

- [x] 17.1 在共享文件读取判断及其注册处限制 view_file、view_knowledge_file、文件搜索、grep 和聊天文件读取，按实际库成员关系校验。用 `make test-backend` 验证。

验收：单选 F 不能读同库 G，选库可读其成员但不扩到交叉库，聊天文件工具和显式 ID 不能越界，保留本轮合法文件。用两个账号从真实请求装配后调用本组工具，覆盖选中、未选可读目标与空集。

Suggested fixture level: expanded - 相同文件跨入口需同一个授权判断。

Minimal mergeable slice: atomic: 相同文件跨入口需同一个授权判断。

**#1456 验证范围**（仅 17.1）

- 选用 Public API、Auth、Shared state。用 `make test-backend` 从两个账号并行请求同一自配智能体并调用实际装配的工具。两人均可读 A、B，F 属于两库，G 仅属 A，H 仅属 B。甲单选 F，两种查看、文件名搜索与 grep 只可见 F。乙选 A，可读 F、G，显式指定 H 或 B 不能取得详情。核对未选库名、文件名、内容、计数与来源不外泄，空集和仅选笔记不能读文件。
- 选用 File IO、Resource limits。核对按 ID 和无目标调用、分页与截断，保留获准的文件夹资料。个人选择为空时本轮明确附件仍可查看、列出、匹配和查询，聊天工具不能用其他 ID 或伪造参数扩权。下一轮只有累计附件时不再可用，重附须有权。
- 选用 Error handling、Legacy compatibility。成员移除、失权、读取故障及错位向量命中不能返回越界正文、私有错误或引用。核对两种 ENABLE_KB_EXEC 分支、知识和聊天文件开关、上传权限及模型能力，随附和普通模型沿用原行为。
- 选用 Documentation。决策记录说明共享文件判断与聊天附件的范围。执行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、Schema、Release、Migration notes。沿用现有开关、工具参数和存储结构，不改依赖、部署或迁移。

## 18. [webui] 限制独立笔记搜索与查看

- 模块：笔记读取
- 前置：14
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：笔记工具可被两种分组注入。
- 排除：新增笔记写权限。

- [x] 18.1 限制独立搜索、查看和重复注入，含 replace_note_content 在读原文、比较、回显前校验范围及原权限。用 `make test-backend` 验证。

验收：普通和笔记聊天仅附加 N 时不能探查可写 M 的标题或匹配信息，M 不变；N 仍需写权，撤权后不返回正文，普通模型不变。用两个账号从真实请求装配后调用本组工具，覆盖选中、未选可读目标与空集。

Suggested fixture level: expanded - 同名查看函数不能被另一分组重新放宽。

Minimal mergeable slice: atomic: 同名查看函数不能被另一分组重新放宽。

**#1457 验证范围**（仅 18.1）

- 选用 Public API、Auth、Shared state。用 `make test-backend` 由两个账号并行请求同一自配智能体，再调用实际装配的工具。均可读 N、M，各选一篇，搜索与查看只返回本人所选。普通聊天和笔记聊天仅明确附加 N 时也只能读 N，传 M 的 ID 或伪造绑定参数不能扩权。空集不得发现、查看或修改任何笔记。
- 选用 Resource limits、Error handling。未选命中排在前面时，限一条仍能返回范围内的命中，片段不含未选内容。对未选可写 M 提交整篇、区间、预期文本匹配与不匹配的替换，拒绝结果不透露存在性、标题、正文、长度或匹配情况。核对未读取原文、未改写、未通知。撤回读权、功能资格或权限查询失败不得返回正文或私有错误。
- 选用 Legacy compatibility。N 只读时不改不通知，有读写权时保留合法更新、通知与错误校验。核对知识组两种 ENABLE_KB_EXEC 分支、独立笔记组开关、同时装配与笔记聊天自动装配，随附和普通大模型仍按原权限搜索、查看和编辑。
- 选用 Documentation。决策记录说明重复入口和编辑前检查。运行 `make lint-scoped`、`make coverage-gate PART=backend`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Release、Migration notes。复用现有配置、笔记数据库和工具参数，无文件读写、迁移、依赖或部署变化。

## 19. [webui] 规范化自配定义并启用发布豁免

- 模块：智能体定义
- 前置：3,4,15,16,17,18
- 契约：D1 · webui-agent-publish-rules
- 当前：旧发布规则对所有模式校验随附库。
- 排除：编辑器控件。

- [ ] 19.1 在模式有效的全部写路径按 D1 移除作者绑定并启用精确 user 豁免，单独改授权使用已存模式。用 `make test-backend` 验证。

验收：创建、更新、授权、导入两分支、同步均通过；私有随附仍拒绝，其他依赖与一并发布不变，失败回滚，管理员无额外豁免。

Suggested fixture level: expanded - 规范化与发布判定须同时切换，否则能发布残留或误拒。

Minimal mergeable slice: atomic: 规范化与发布判定须同时切换，否则能发布残留或误拒。

## 20. [webui] 让作者确认随附或使用者自配

- 模块：智能体编辑器
- 前置：19
- 契约：D1 · webui-agent-center
- 当前：编辑器只有随附资料区。
- 排除：个人准备。

- [ ] 20.1 在智能体创建和编辑支持两模式，切换自配说明并确认解除绑定，失败保留草稿。用 `make test-frontend` 验证。

验收：取消、重试、切回、重开、未设模式和大模型设置均符合 D1，技能及无关字段不丢。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 确认与保存载荷组成同一次编辑。

## 21. [webui] 从卡片为单个智能体配置知识库

- 模块：个人配置入口
- 前置：9,19
- 契约：D5 · webui-agent-center、webui-agent-preparation
- 当前：只有作者可以在定义里选库。
- 排除：改变召唤行为。

- [ ] 21.1 接通卡片和准备窗口的个人配置读写，先支持知识库搜索分页、保存清空、失效提醒及身份过期重读，保留已有其他类型选择。用 `make test-frontend` 验证。

验收：只读员工可配置、改选、清空，选中跨页保留，迟到读和失败不覆盖配置，关闭不跳转，换账号隔离。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 卡片到个人配置读写是首条可用闭环。

## 22. [webui] 选择已有的可读单个文件

- 模块：文件选择
- 前置：21
- 契约：D5 · webui-agent-preparation
- 当前：个人窗口尚无单文件检索。
- 排除：直接上传。

- [ ] 22.1 并行使用本人文件搜索与知识库文件搜索，独立分页、按文件 ID 去重并核对读权和处理成功状态，支持选择或移除 file 引用。用 `make test-frontend` 验证。

验收：未入库本人文件可选，重复来源合一，同 ID 库和文件分开，部分查询失败可重试，失权隐去详情。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 文件搜索和绑定必须有可用落点。

## 23. [webui] 选择已有的可读笔记

- 模块：笔记选择
- 前置：21
- 契约：D5 · webui-agent-preparation
- 当前：个人窗口尚无笔记检索。
- 排除：文件选择。

- [ ] 23.1 按功能资格接入笔记查找和分页，保存 note 引用，允许移除。用 `make test-frontend` 验证。

验收：无资格不发请求，跨页多选去重，存量失权仅提示，恢复重读，同 ID 的库不受影响。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 资格控制必须覆盖搜索和选中。

## 24. [webui] 在保存时上传个人文件

- 模块：个人文件草稿
- 前置：12,22
- 契约：D4 · webui-agent-preparation、webui-agent-knowledge-config
- 当前：选择已有文件无法绑定本地文件。
- 排除：其他上传入口。

- [ ] 24.1 按权限暂存本地选择，点击保存才上传，跟踪每件上传结果、版本和回执，绑定、重试与取消遵循 D4。用 `make test-frontend` 验证。

验收：未保存取消零请求，处理失败不改原选择，丢回执后凭原身份与原键撤销，晚到上传不复活，清理失败可重试，成功文件保留。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 上传一旦发生就必须有对应的撤销与重试路径。

## 25. [webui] 按直接成员分别配置并共享结果

- 模块：成员准备
- 前置：21
- 契约：D5 · webui-agent-preparation
- 当前：窗口仅处理当前智能体。
- 排除：团队运行。

- [ ] 25.1 按 D5 解析团队领导和合格成员，按实际成员 ID 复用配置并分别保存，汇总缺项，失效提示不暴露详情。用 `make test-frontend` 验证。

验收：同一成员跨团队和独立入口复用，重复、自指、嵌套、不可读和停用不展开；一成一败只重试失败项，切换不串写。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 成员枚举和独立状态是同一复用边界。

## 26. [webui] 提示并添加绑定的脚本包

- 模块：脚本包添加
- 前置：21
- 契约：D5 · webui-agent-preparation
- 当前：绑定不代表本人已添加。
- 排除：自动开启。

- [ ] 26.1 在窗口接技能中心分页和添加操作，覆盖只有脚本包的随附智能体，按英文名和实际资格判定缺项。用 `make test-frontend` 验证。

验收：后续页可添加，默认可用、已关闭、失权和说明型技能不误报，关闭工作区零请求，失败可重试，提示新沙箱时机。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 缺项和添加结果必须用同一资格。

## 27. [webui] 手动开启已关闭的包

- 模块：脚本包个人开关
- 前置：26
- 契约：D5 · webui-agent-preparation
- 当前：关闭项不能从窗口恢复。
- 排除：更改默认资格。

- [ ] 27.1 展示主动关闭状态和独立开启操作，保留个人添加规则，刷新技能状态。用 `make test-frontend` 验证。

验收：仅关闭不触发缺项，添加不代开启，开启也不添加，失败状态可重试，成功后提示挂载条件。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 个人开关的显示与写回不可拆。

## 28. [webui] 跨成员去重并保留分项结果

- 模块：团队脚本包
- 前置：25,27
- 契约：D5 · webui-agent-preparation
- 当前：单个包可能被多个成员绑定。
- 排除：派发与执行。

- [ ] 28.1 汇总合格成员和领导的脚本包，共享同名包操作结果，成员保存和包操作互不回滚。用 `make test-frontend` 验证。

验收：两成员同包只操作一次，部分失败或跳过保留成功项，迟到响应不覆盖新窗口，团队缺项即时更新。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 重复项与部分结果共同决定团队状态。

## 29. [webui] 按准备状态决定是否弹窗

- 模块：中心召唤
- 前置：22,23,24,28
- 契约：D5 · webui-agent-center、webui-agent-preparation
- 当前：召唤总是直接打开新聊天。
- 排除：聊天选择器。

- [ ] 29.1 召唤时核验最新状态，缺项先准备，允许继续、跳过或取消；失败可重试或跳过。用 `make test-frontend` 验证。

验收：无缺项及仅部分失效不自动弹，成功复用，跳过只导航一次，取消不导航，编码 ID 和禁用行为保持。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 核验与导航必须在同一次操作裁决。

## 30. [webui] 独立打开配置并标记缺项

- 模块：选择器列表
- 前置：22,23,24,28
- 契约：D5 · webui-selector-kinds、webui-agent-preparation
- 当前：选择器只能选模型。
- 排除：已选项提醒。

- [ ] 30.1 聊天选择器列表复用准备窗口，缺项才标记，已配置仍有入口；同时支持鼠标和键盘。用 `make test-frontend` 验证。

验收：筛选、虚拟行、键盘及多选下打开不改选择或草稿，普通选择不弹窗，非聊天用途和大模型不显示。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 入口和选择事件隔离须同批交付。

## 31. [webui] 让直链和已有对话看到缺项

- 模块：聊天当前选择
- 前置：30
- 契约：D5 · webui-selector-kinds
- 当前：收起选择器时看不到列表项。
- 排除：调整发送流程。

- [ ] 31.1 在已选智能体旁提供可点击缺项标记，按账号、会话和多选目标刷新。用 `make test-frontend` 验证。

验收：直链或旧会话不弹窗、不阻断发送，清空后重现，保存后消失，切换账号和乱序读取不串用。

Suggested fixture level: expanded - 涉及跨组件个人状态或共享入口。

Minimal mergeable slice: atomic: 标记必须能直接定位需要配置的目标。

## 32. [webui] 验证两个员工的真实配置隔离

- 模块：配置冒烟
- 前置：9
- 契约：D2,D6 · webui-agent-knowledge-config
- 当前：现有冒烟没有个人知识接口。
- 排除：浏览器交互。

- [ ] 32.1 在隔离服务跑本人读写、撤权和再授权，测路由注册、身份版本、拒绝码和清理。用 `make smoke` 验证。

验收：验证 401/403/404/409/412/422/428、双人同智能体和失效恢复，清理测试资源。

Suggested fixture level: expanded - 需要一条跨会话真实授权链。

Minimal mergeable slice: atomic: 需要一条跨会话真实授权链。

## 33. [webui] 验证真实文件暂存与撤销

- 模块：上传冒烟
- 前置：11,12
- 契约：D4 · webui-agent-knowledge-config
- 当前：配置接口冒烟不能证明存储清理。
- 排除：通用文件清理。

- [ ] 33.1 用隔离存储跑上传、绑定失败后取消及成功后旧回执保护。用 `make smoke` 验证。

验收：丢回执后撤权、同 ID 重建和取消先到都只清理原孤立字节与索引，已提交原件保留，跨人无效，失败也收尾。

Suggested fixture level: expanded - 同一文件须跨越上传和取消边界。

Minimal mergeable slice: atomic: 同一文件须跨越上传和取消边界。

## 34. [webui] 证明检索实际使用个人资料

- 模块：传统检索联调
- 前置：9,14
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：单模块不能证明最终请求内容。
- 排除：原生工具。

- [ ] 34.1 在真实聊天处理链捕获传统检索输入和最终模型请求，使用不同用户、可区分资料和同一智能体。用 `make test-backend` 验证。

验收：并发两人各见其选，失效和修改后下一次立即生效，空配置只用显式资料，无旧标签和来源。

Suggested fixture level: expanded - 同一链必须观测检索和最终输入。

Minimal mergeable slice: atomic: 同一链必须观测检索和最终输入。

## 35. [webui] 验证两轮对话中不同工具组共用同一范围

- 模块：原生工具联调
- 前置：9,15,16,17,18
- 契约：D3 · webui-agent-knowledge-runtime
- 当前：单看工具清单无法证明执行结果。
- 排除：传统检索。

- [ ] 35.1 用同一已保存会话首轮附加 F、次轮不附加并收回权限，观察最终模型正文、两类标签、来源及重复工具注入，验证各组不会互相放宽。用 `make test-backend` 验证。

验收：第二轮不重注入 F 的名称、URL、ID 或来源，文件和笔记含编辑读取不能借另一入口越界，恢复读权且明确重附才可用，随附不变。

Suggested fixture level: expanded - 同一历史与多组工具共存才能观察重复注册和标签回填。

Minimal mergeable slice: atomic: 同一历史与多组工具共存才能观察重复注册和标签回填。

## 36. [webui] 验证作者模式切换与发布

- 模块：作者浏览器验收
- 前置：20
- 契约：D1 · webui-agent-center、webui-agent-publish-rules
- 当前：尚无浏览器覆盖自配发布。
- 排除：个人准备。

- [ ] 36.1 用真实编辑页保存、重开、切回并发布，核验服务器定义和授权。用 `make verify-ui` 验证。

验收：私有随附拒绝，取消保留，确认自配后原件保留且可发布，其他依赖仍拒绝。

Suggested fixture level: expanded - 跨浏览器状态和服务端回执。

Minimal mergeable slice: atomic: 一次模式往返证明发布规则与 UI 一致。

## 37. [webui] 证明一次配置跨入口复用

- 模块：个人浏览器验收
- 前置：29,31
- 契约：D5 · webui-agent-center、webui-agent-preparation、webui-selector-kinds
- 当前：缺少真实卡片到聊天的复用证据。
- 排除：团队派发。

- [ ] 37.1 真实员工由卡片配置三类资料，经召唤、直链、已有对话和选择器修改、清空并发送。用 `make verify-ui-ocu` 验证。

验收：配好后不再弹，缺项可跳过，多选草稿保留，提交后下个请求用新选择，另一用户看不到配置。

Suggested fixture level: expanded - 跨浏览器状态和服务端回执。

Minimal mergeable slice: atomic: 同一账号必须跨入口连续操作才能证明复用。

## 38. [webui] 验证保存才上传和取消保护

- 模块：上传浏览器验收
- 前置：24
- 契约：D4 · webui-agent-knowledge-config、webui-agent-preparation
- 当前：缺少浏览器取消证据。
- 排除：普通文件管理。

- [ ] 38.1 通过真实个人窗口跟踪文件选择、失败重试、取消和已绑定文件读取。用 `make verify-ui-ocu` 验证。

验收：保存前零上传，丢回执后即便目标被删也可取消，清空配置后在另一智能体搜索并绑定同一原文件 ID，未再次上传，其他人不可见，无权限不能上传。

Suggested fixture level: expanded - 跨浏览器状态和服务端回执。

Minimal mergeable slice: atomic: 一次草稿生命周期必须跟踪同一文件。

## 39. [webui] 验证多成员和脚本包的部分成功

- 模块：团队浏览器验收
- 前置：29,31
- 契约：D5 · webui-agent-preparation
- 当前：尚无跨成员准备验收。
- 排除：实际团队执行。

- [ ] 39.1 用已有成员引用从中心进入并在选择器复核，验证复用、部分失败、只重试失败操作和包个人开关。用 `make verify-ui-ocu` 验证。

验收：重复成员与同名包不重复写，跳过不回滚，手动关闭不反复弹窗，工作区关闭不请求包。

Suggested fixture level: expanded - 跨浏览器状态和服务端回执。

Minimal mergeable slice: atomic: 同一团队需要跨入口核对成功项。

## 40. [webui] 登记智能体平台边界和验证证据

- 模块：工程契约
- 前置：19,32,33,34,35
- 契约：D1,D2,D3 · webui-agent-knowledge-config、webui-agent-knowledge-runtime、webui-agent-publish-rules
- 当前：现行边界未描述个人配置。
- 排除：变更规则强度。

- [ ] 40.1 同步 CONTEXT、术语、权限说明和 AGENTS 验证矩阵，记录真实接口、身份隔离、风险与回滚，遵守人工接受要求。用 `make doc-gate` 验证。

验收：所有命令可用，表述区分随附和自配，覆盖三类读权、文件撤销、冒烟及工具证据边界。

Suggested fixture level: none - 仅更新文档和验收说明。

Minimal mergeable slice: atomic: 同一公共接口的工程契约必须一致。

## 41. [webui] 说明一次配置和召唤准备

- 模块：员工指南
- 前置：36,37,38,39
- 契约：D4,D5 · webui-agent-center、webui-selector-kinds、webui-agent-preparation
- 当前：员工指南缺少跨入口流程。
- 排除：生产部署。

- [ ] 41.1 按已验证行为说明模式往返、选择与清空、上传和取消、失效、分项重试、个人开关与新沙箱挂载，补浏览器验证矩阵。用 `make doc-gate` 验证。

验收：从指南可复现卡片、直链、团队及跳过流程，明确无团队运行或生产验证结论。

Suggested fixture level: none - 仅更新文档和验收说明。

Minimal mergeable slice: atomic: 员工流程与相应证据须一致。
