# Plan 3 WP3 · 实施任务

以 [设计](design.md) 的用户确认、接口契约和同名生命周期为准。每组对应一个独立交付物。前置编号指本文件任务组。规格按 `specs/<能力>/spec.md` 查阅。默认仓库是 WebUI，`[ocu]` 在相邻的 open-computer-use 实现，issue 留在 WebUI。同文件上的并行改动在合并前重新核对。

每组的命令是该项验收路径。另遵守 [仓库门禁](../../../AGENTS.md) 与[验证矩阵](../../../docs/agents/verification-matrix.md)。迁移须运行 `make db-verify`，该命令只证明空库升降级。接口须运行冒烟，关键路径附评审和专项证据，界面附桌面截图及零意外错误。实现与原行为红测、修复后绿测、受影响的旧断言和必要说明同批交付。客户端与首个使用者一起合并，文案走 i18n 生成。各界面都验证 OCU 关闭时不发包请求且原生功能正常。

- 1–17 对齐两类权限、存储与内部注册协议。涉及旧默认公开、管理员绕过、标签响应、内部参数的断言在改变对应行为时更新，保留其他拒绝与回滚证据。
- 18–26 接通 OCU、锁定已合并版本并检验同步。员工上传在第 24 组开放，必须先有个人可用性、添加、发布、代际隔离及两仓联调。中间版本仅供分支验证，不能混合投产。
- 27–52 迁移桌面入口、卡片与个人选择。手选和运行验证分开。先在 38–42 逐项复用旧控件及配对测试，再在 49–50 迁移浏览器流程，最后在 51–52 分别撤下薄容器。每组核对含删除的 400 行预算，不留并行实现。
- 53–59 交付智能体绑定、发布与模型接收证据。60–61 更新术语与文档。编排器仅在全部任务合并验收后归档，更新过时的能力 Purpose 描述并严格校验。

## 1. [webui] 建立个人添加与脚本包名称占用记录

- [x] 1.1 在 `add_skill_user_install` 迁移引入 `skill_user_install` 复合主键与类别约束、`ocu_skill_name_owner` 名称主键及非空 `owner_id`、`generation`。用 `make test-backend` 中新增真实迁移 pytest 验证。从父版本插入原生技能、两个 ZIP、通配与具名授权、个人关闭样本，升降再升后逐个检查原内容、权限和开关不变，未推断添加，按 `created_by` 回填，各包生成彼此不同的 32 位小写十六进制随机 UUID，非法键或类别不能入库。降级只删除新增表。

归属：数据迁移

前置：无

规格：`webui-skill-center`、`ocu-uploaded-skills`、`ocu-skill-registry-api`

现状：旧库只有技能、授权和关闭记录。

Suggested fixture level: expanded - 涉及迁移与持久化身份

Minimal mergeable slice: atomic: 数据库版本必须一次建立后续写入依赖的两项约束。

**#1283 验证范围**（仅任务 1.1，沿用设计中的身份与回滚约定）

- 选用 Schema、Shared state。用真实 Alembic 迁移验证两张表的主键与非空约束。重复键、空值和未知类别写入失败，同一文本键可按用户和类别区分。名称占用不随包或账号级联删除。
- 选用 Auth、Legacy compatibility、Resource limits。对照升级前后的技能内容、ZIP 字节、标签、授权及个人关闭记录。回填仅读名称和创建者，不载入 ZIP，不推断添加。验证每个存量名称的所有者和独立的随机 UUID。
- 选用 Rollback、Migration notes。按 1.1 验证升降再升，另跑 `make db-verify` 验空库。决策记录说明降级丢失的新增状态及恢复写入的条件，跑 `make doc-gate` 和 `make decisions-verify`。后端另跑 `make lint-scoped`、`make coverage-gate PART=backend` 和 `make smoke`。
- 未选 Public API / CLI、Config、File IO、Release。沿用现有 Alembic 入口与环境，不改接口、文件操作、依赖或发布流程。后续写入、并发及注册表消费由后续任务验收。

## 2. [webui] 让脚本包所有者可读

- [x] 2.1 原有个人列表和单项读取判定纳入所有者，保持按名称过滤和无 ZIP 投影。用 `make test-backend` 验证。无授权的所有者能读；陌生人、匿名及未验证账号不越权；组、通配和两态管理员读取绕过有对照。已有场景把上传者排除在私有项之外时同步调整。

归属：上传读取

前置：无

规格：`ocu-uploaded-skills`、`ocu-uploaded-skill-preferences`

现状：读取只认授权与管理员绕过。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 列表和单项读取共用同一访问谓词。

**#1284 验证范围**（任务 2.1）

- 选用 API、Auth、Error handling。个人列表、按名开关与内部清单复用同一读取判断。已验证所有者以存活包 `created_by` 匹配用户 ID，无授权仍能读取。个人接口匿名及待审核返回 401，陌生人列表无私有包，操作与缺失同为 404 且不写入。保留直接、组、通配授权和管理员绕过开关两态，管理权不单独赋予个人读取权。
- 选用 Resource limits、Legacy compatibility。用模型和真实路由测试核对空名称集、限定名称、排序、去重和 SQL 不读 ZIP。个人列表字段不变，关闭后仍可见但不进内部清单，重新开启后恢复。保留内部密钥与已有管理权限矩阵。
- 选用 Documentation。同步直接受影响的权限说明和决策记录。运行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Concurrency、Release。只调整读谓词，不改配置、文件、表、写入顺序或依赖。首传、添加、个人关闭规则与注册协议另有任务。

## 3. [webui] 约束原生技能管理资格

- [x] 3.1 原生创建、内容更新、授权更新、全局开关和删除统一检查管理资格，保留原生所有者、写协作者和管理员规则。用 `make test-backend`（真实数据库与 API 用例）验证。只有导入权限不能创建；失去管理权限不能借旧写授权修改。覆盖读者、写者、所有者、管理员权限矩阵，原生详情读取不变。

归属：原生权限

前置：无

规格：`webui-skill-center`

现状：导入权限可创建，写操作未统一核对工作空间资格。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 同一管理资格必须守住所有可替代的原生写路径。

**#1285 验证范围**（任务 3.1）

- 选用 API、Auth。以真实数据库和会话调用 `routers/skills.py` 的创建、内容更新、授权更新、全局开关和删除。创建需管理员或 `workspace.skills`，仅导入权限不足。其余四项员工还须是所有者或有直接或组写权。管理员不受个人读取绕过开关限制。
- 选用 Shared state、Error handling。逐入口对照读者、写者、所有者、管理员及管理权限被撤回后的结果。合法写入核对持久化，失权、仅读、匿名及待审核返回 401，目标缺失的已验证请求沿用 404。拒绝后内容、归属、授权、激活状态不变，删除未发生。
- 选用 Legacy compatibility、Documentation。验证原生详情可读与拒绝路径不变，保留旧授权过滤、事件与事务，记录决策。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Resource limits、Release。复用现有权限与存储，未引入文件、批处理或新依赖。脚本包管理、发布意图、普通编辑省略字段时的保留规则与界面不在本组。

## 4. [webui] 用公开意图原子修改原生技能授权

- [x] 4.1 为原生 `access/update` 增加严格布尔 `{published}`，与旧 `{access_grants}` 二选一，操作结果返回存储后的授权。按事务中的当前授权只改公开通配，保留管理员主动定向授权路径。用 `make test-backend` 验证。两字段同时给或均缺、非法类型 422；管理员并发新增或撤销具名授权不会被旧快照还原或丢弃。新公开校验两项分享权限，无发布权者可撤回；显式整表请求保留既有过滤且不能绕过权限。

归属：原生发布

前置：3

规格：`webui-skill-center`

现状：旧授权过滤可能在普通保存时剥掉已有授权。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 该入口的两种请求意图必须明确互斥，才能防止把发布误作整表替换。

**#1286 验证范围**（任务 4.1）

- 选用 API、Schema。原生 `POST /api/v1/skills/id/{id}/access/update` 只接收一个意图，严格布尔 published 或兼容的 access_grants 数组；同时出现、均缺、null 或错误类型 422。成功返回含实际授权的原生技能，核对响应与数据库。
- 选用 Auth、Legacy compatibility。保留 #1285 管理及写资格、401/404 和旧显式授权过滤。员工新增公开需要两项分享权限，旧整表不得绕过或部分落库。有管理权但缺任一分享权限仍能撤回。管理员可显式更换定向授权，公开开关不能重新过滤已有具名授权。
- 选用 Concurrency、Error handling。持有写权后读取最新状态，开只补 `user:*:read`，关移除公开通配。验证管理员把 A 改为 B 后发布或撤回保留 B、不恢复 A，重复操作幂等，失去写授权不再可写，失败不改内容、激活、授权且不发成功事件。真实数据库及路由覆盖两种会话共享模式。
- 选用 Documentation。记录决策，执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Resource limits、Release。无配置、文件、批量或依赖改动。普通保存由第 5 组接续，不改前端。

## 5. [webui] 让原生技能内容与公开意图同事务保存

- [x] 5.1 原生创建和更新支持同事务可选严格布尔 `published`；不传授权与公开意图的普通更新保留当前授权、激活、未修改的元数据和归属。用 `make test-backend` 验证。显式授权与公开意图同给或非法格式 422；创建、更新和旧授权载荷新增公开都需两项分享权限。并发授权增撤与普通编辑不相互覆盖，失去分享资格不导致普通内容保存悄然撤销授权，失败不写半份数据。

归属：原生内容授权

前置：4

规格：`webui-skill-center`

现状：内容更新接受整表授权，编辑可能带回过期授权或重新激活。

Suggested fixture level: expanded - 内容、授权与全局启停共享数据库事务

Minimal mergeable slice: atomic: 同一次编辑的正文和可见性必须一起提交或一起失败。

**#1287 验证范围**（任务 5.1）

- 选用 API、Schema。真实调用原生创建与更新，支持可选严格布尔 `published`。与显式 `access_grants` 同时提交、非法布尔或显式 null 的公开意图返回 422，原状态不变。保持原生 ID 校验及成功响应。创建省略两字段时默认私有。
- 选用 Auth、Legacy compatibility。复用第 4 组发布校验、旧授权过滤及管理资格。管理员和有写资格的员工成功，员工新增公开须两项分享权限，旧授权载荷也不能绕过。无分享资格者仍可普通保存或撤回，不能重新发布。保留匿名、非管理人员、缺失目标及写失败的既有错误语义。
- 选用 Concurrency、Error handling。两种会话共享模式下，用真实数据库验证等待时增撤定向授权、撤回公开、停用和写资格变化。普通保存保留当前授权、启停、未改元数据和归属。发布只改公开通配，内容与授权一起成功或一起回滚，失败无事件。核对提交结果与存储行。
- 选用 Documentation。同步说明和决策，执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Resource limits、Release。无配置、文件、批处理或依赖改动。前端表单、访问对话框、其他资源均不在本组。

## 6. [webui] 清理原生技能的个人添加

- [x] 6.1 删除原生技能时同事务清理 native 添加，隔离同键上传项及其他资源，确保原生 ID 重建不会继承添加。用 `make test-backend`（真实数据库与 API 用例）验证。删除成功无孤儿，模拟失败还原技能、授权和添加，另一类同键项完整保留。

归属：原生删除

前置：1,3

规格：`webui-skill-center`

现状：旧删除只清理授权。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 清理只能与原有删除一起提交。

**#1288 验证范围**（任务 6.1）

- 选用 API、Auth、Legacy compatibility。真实 DELETE 成功返回 200 true，成功后才发送一次删除事件。管理员、合格所有者和写协作者可删，匿名、待审核及无写资格沿用 401，缺失及重复删除 404，拒绝时不改任何记录。
- 选用 Schema、Concurrency。取得原生技能写锁后复核资格，同一事务清除当前技能、对应 skill 授权和所有用户的 native 添加。重用同 ID 后无旧授权及添加，其他技能和同键脚本包的内容、归属、授权、添加与开关均不变。不为原生名称保留占用。
- 选用 Error handling。两种会话共享配置下，在清理期间或提交时注入失败，验证调用方可识别失败，技能、授权和全部添加均还原，不发送删除事件。个人添加接口及其与删除的真实竞争在第 13 组验收。
- 选用 Documentation。记录删除和回滚边界，执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。未选 Config、File IO、Resource limits、Release。只涉及现有数据库关联清理，不改文件、限额、配置或依赖。

## 7. [webui] 保护在用名称并让首传默认私有

- [x] 7.1 管理员首传和重建默认私有。包、名称归属与创建标识同事务落地，存量未登记按真实创建者补齐，首次及重建生成新 `generation`，原地替换保留标识。用 `make test-backend` 验证。无通配、并发首传不覆盖，替换保留原主、授权和偏好，失败不留占用。同步 `make smoke` 与管理员浏览器首传夹具，将通配断言移至显式授权后，旧库已发布记录不变。通过管理员现有 `access` 授权，不依赖后续发布入口。

归属：上传事务

前置：1,2

规格：`ocu-uploaded-skills`、`ocu-skill-registry-api`

现状：管理员首传自动公开，按名替换不查所有者。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 名称占用、创建标识和私有默认必须随包同一次创建，不能先写再补。

**#1289 验证范围**（任务 7.1）

- 选用 API、Auth、Legacy compatibility。管理员首传返回 200，原响应字段不变，无通配、显示名、个人添加或关闭。普通员工仍为 401，工作区关闭 404，保留内置名、ZIP 校验、鉴权先于读取和上传上限。所有者可读，他人无授权不可读。同步 `make smoke`、`make verify-ui-ocu`，先证私有，再经现有管理员 access 显式授权，核对通配。
- 选用 Schema、Concurrency。以真实数据库独立会话竞争同一空闲名称，只有一方提交，另一方 409，不转为替换。按设计在 SQLite 和 PostgreSQL 使用实际写入或行锁与条件写入。赢家的归属、字节、摘要与独立 UUIDv4 一致。普通替换保留创建标识、创建者、创建时间、显示名、授权、添加和开关。未登记的在用包按原创建者补齐。
- 选用 Resource limits、Error handling。沿用限流读取，不加载旧 ZIP。管理员重建保留仍存在的原账号归属，原账号消失才接管，同字节也换标识并重置个人状态。注入失败验证首传不留占用，替换及重建不损坏原有状态。删除路径及其竞争由第 8 组接续。
- 选用 Documentation。同步受影响的授权说明、验证矩阵与决策记录。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Release。沿用现有配置、数据库 ZIP 存储和依赖，不改文件路径、内部注册协议或部署，不开放员工上传。

## 8. [webui] 删除脚本包但保留名称归属

- [x] 8.1 按所有者及管理资格删除，原子清除包、显示名、授权、添加和关闭，保留名称、所有者和最后 `generation`。验证管理员代重建和名称竞争。用 `make test-backend` 验证。按真实行补齐未登记名称，按用户 ID 判定，账号删除才由重建的管理员接管；同字节重建也换标识且无旧设置，重复删除 404。失败回滚，并发重建不串代。非所有者冲突仅在存储层证明，暂不开放员工上传。

归属：上传删除

前置：7

规格：`ocu-uploaded-skills`、`ocu-uploaded-skill-preferences`、`ocu-skill-registry-api`

现状：旧删除只清除包、授权和个人关闭，没有名称保留契约。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 释放名称和清理数据不能分开提交。

**#1290 验证范围**（任务 8.1）

- 选用 API、Auth。真实 DELETE 覆盖管理员与具备 `workspace.skills` 的员工所有者成功 200 true，失权所有者、可读非所有者 403，不可读、缺失、重复或工作区关闭 404，匿名及待审核 401。越权不改状态。管理员清理未知名孤儿授权和关闭记录仍返回 404，不得为不存在的包创建占用。
- 选用 Schema、Resource limits、Legacy compatibility。按存活包真实创建者补齐缺失记录，同一事务清除 ZIP、显示名、授权及所有人的 uploaded 添加和关闭，不读 ZIP。保留名称、用户 ID、最后创建标识，不影响同键原生记录及智能体绑定。删除后现有列表和内部清单无该包，内部下载 404。
- 选用 Concurrency、Error handling。与上传共用按名称排序的写入约束，故障注入验证完整回滚，旧请求不能删除同名新包。真实会话竞争重建只有一个成功。同字节也换代，原账号在则保留归属，删除账号后仅管理员重建可接管。存储层验证其他用户不能替换或抢占，不开放员工上传。
- 选用 Documentation。同步删除说明和决策记录，运行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Release。沿用数据库存储、现有配置及依赖。授权和开关写入的并发保护由第 9 组交付，用户下载由第 11 组交付。

## 9. [webui] 串行化上传技能授权和个人开关写入

- [x] 9.1 让管理员 `access` 与个人 `toggle` 和删除遵从同一事务排序，写入时核对当前资源与授权。用 `make test-backend` 验证。并发删除后无孤儿授权或关闭记录，仅管理员可作定向只读授权，失败或重复切换不扩大权限，先前状态不能写入同名重建包。

归属：上传生命周期

前置：8

规格：`ocu-uploaded-skills`、`ocu-uploaded-skill-preferences`

现状：先查包再写授权或开关可能与删除交错。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 约束的是同一名称删除时所有关联写入的互斥，单留一个未保护写口即不成立。

**#1291 验证范围**（任务 9.1）

- 选用 API、Auth。管理员 access 仅接收合法只读授权，员工（含所有者）无权操作。个人 toggle 只允许当前已验证读者，保留所有者、组、直接、通配与管理员绕过两态。匿名和待审核返回 401，缺失或不可读 404，非法授权及非严格布尔值 422，拒绝不得写入。
- 选用 Concurrency、Error handling。以独立数据库会话交错授权、个人开关与删除。先写后删应彻底清理，先删后写不得留下孤儿记录，重建后旧请求不得改写新包。等待期间撤权后 toggle 拒绝。失败回滚不改变既有归属、授权和开关，重复启停幂等且仅影响本人。
- 选用 Legacy compatibility、Resource limits、Documentation。沿用上传和删除的名称锁，兼容未登记存量包。响应保持原有字段，不读取 ZIP，不改添加记录。核对个人列表及内部清单，保留现有启用公式。记录决策并执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Schema、Release。不改配置、文件路径、表结构或依赖。第 10 组接续启用公式，第 14 组接续公开开关。

## 10. [webui] 统一个人可用性和 OCU 注册清单

- [x] 10.1 个人列表、`toggle` 和内部 `user-config` 共用最终可用判定。个人开关只改本人关闭状态，返回实际 `enabled`，不等价于添加。用 `make test-backend` 验证。本人、当前管理员拥有且全员公开、显式添加三者取一，再检查读权限与关闭状态。私授、角色变化、撤权复权、缺失所有者、未知邮箱与 OCU 关闭均有对照。内部清单与个人列表一致且不读 ZIP。

归属：技能可用性

前置：1,2,9

规格：`webui-skill-center`、`ocu-uploaded-skill-preferences`、`ocu-skill-registry-api`

现状：脚本包现有 enabled 只代表没被个人关闭。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 个人列表与内部清单若采用不同判断会把界面关闭的脚本交给沙箱。

**#1292 验证范围**（任务 10.1）

- 选用 API、Auth、Schema。个人列表保留可读项，只有本人拥有、当前管理员拥有且有 `user:*:read`、本人显式添加该 uploaded 键三者之一成立，且未被本人关闭，才返回 enabled 为真。管理员读取绕过只提供读权。私授、同键原生添加、他人添加、缺失所有者不赋予默认启用。
- 选用 Shared state、Error handling。用真实库与 API 对照所有者角色升降、授权撤回和恢复、个人关闭与再开启。toggle 只改本人关闭记录，返回实际可用值，不能代替添加。失权时列表不可见、开关 404，保留原偏好。沿用匿名及待审核 401、非法输入 422、工作区关闭 404。
- 选用 Legacy compatibility、Resource limits。验证同一用户的内部清单与个人列表中 enabled 为真的项逐项一致、不重复、不加载 ZIP，未知邮箱返回空清单。保留字段、内部认证、名称过滤及已有写入排序。不提前增加下载协议或创建标识字段（第 17 组），不新增添加接口（第 13 组）。
- 选用 Documentation。同步操作说明和决策，执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Release。使用现有权限、数据库和依赖，不涉及文件写入或部署。

## 11. [webui] 提供按读权限下载的 ZIP

- [x] 11.1 实现会话 `GET /api/v1/ocu/skills/{name}/download`，附件名使用合法英文名，返回原始字节。用 `make test-backend` 验证。未添加或已关闭仍按读权下载，摘要相符。管理员读取绕过关闭时可列管理项但无权个人下载为 404，开启时能读。未认证或仅有内部密钥 401；失权、缺失及 OCU 关闭 404。

归属：用户下载

前置：2

规格：`ocu-uploaded-skills`

现状：下载仅有 OCU 内部密钥路径。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 只新增一个下载接口及其授权证明。

**#1293 验证范围**（任务 11.1）

- 选用 API、Auth、File IO。真实 GET `/api/v1/ocu/skills/{name}/download` 仅按当前已验证用户读权限返回 200、原始 ZIP 和正确摘要。附件使用经过验证的英文名称加 .zip，显示名不参与。保留所有者、直接、组、通配及管理员读取绕过两态，未添加、已关闭或缺少管理权限仍能按读权限下载。
- 选用 Concurrency、Resource limits、Error handling。授权与字节来自同一存活包，不做先授权再无条件按名下载。未认证、待审核和仅携带内部密钥返回 401，失权、不可读、非法名、缺失、仅有占用及工作区关闭返回 404，拒绝无 ZIP，下载不写入任何状态。
- 选用 Legacy compatibility、Documentation。内部下载继续独立校验标识与摘要，普通列表不加载 ZIP。更新路由快照、说明及决策。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Schema、Config、Release。无表结构、配置、依赖或部署变动，前端入口由第 36 组接续。

## 12. [webui] 合并两类技能的查询与分页

- [x] 12.1 注册 `GET /api/v1/skill-center/`，按设计的字段和查询参数合并可读元数据；全部和我的独立过滤，排序后每页 30。原生资格复用相同判定并叠加全局 is_active。用 `make test-backend` 验证。同键两项不串，合并后跨第 30 条仍稳定，搜索中英文与描述。无权限数据不进总数；管理资格、个人关闭、激活和来源准确；非法参数 422，功能关闭仅原生。真实路由同时核对管理员绕过开启与关闭时对私有脚本包的中心结果、个人列表、管理列表和会话下载，管理可见不等于可读。

归属：中心查询

前置：3,10,11

规格：`webui-skill-center`

现状：两类列表各自检索和计数。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 单一分页总数必须在两类过滤并合并之后计算。

**#1294 验证范围**（任务 12.1）

- 选用 API、Schema、Resource limits。真实 GET `/api/v1/skill-center/` 返回设计规定的轻量字段、类型专有状态及过滤后总数。默认全部，`mine` 为本人拥有或添加的可读项并集，按 (kind,key) 区分。搜索去首尾空白，名称、显示名和描述按不区分大小写的字面子串匹配，叠加 kind 与 usable。按更新时间秒降序、类别和键升序合并，31 项同时间跨页返回 30、1、0 条，总数均 31。查询不取原生正文或 ZIP，无逐项数据库请求，不暴露授权或联系方式。
- 选用 Auth、Error handling。匿名与待审核 401，非法枚举、布尔、非正整数页码 422。缺失所有者为 null，非管理人员能读。OCU 关闭时只返回可读原生项，上传专属请求 404。管理员读取绕过两态同时对照中心、个人列表、管理列表、会话下载，私有不可读项不计数。
- 选用 Shared state、Legacy compatibility。复用权限与可用性判断，覆盖直接、组、通配、所有者、协作者、缺管理资格、角色变化、撤权、同键异类、关闭与停用。核对 owned、published、added、default_enabled、enabled、write_access 以及原生 is_active 或上传 disabled。保留旧列表及内部清单。
- 选用 Documentation。同步路由快照、说明和决策。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。未选 Config、File IO、Release。只读现有配置与数据，不新增依赖或文件写入，添加和 UI 另做。

## 13. [webui] 持久化个人添加和移除

- [x] 13.1 实现 `PUT /api/v1/skill-center/{kind}/{key}/install`，以会话用户为准幂等写入并返回新状态；与同一资源删除排序。用 `make test-backend`（真实数据库与 API 用例）验证。两种类别可独立添加，同人重复请求无重复行。移除保留关闭，失权隐藏、复权恢复，未知或不可读 404、非法正文 422，竞争删除不遗留记录。

归属：个人安装

前置：6,10,12

规格：`webui-skill-center`、`ocu-uploaded-skill-preferences`

现状：没有个人添加接口。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 添加和移除共用同一主键与目标状态，必须可逆。

**#1295 验证范围**（任务 13.1）

- 选用 API、Auth、Schema。真实 PUT `/api/v1/skill-center/{kind}/{key}/install` 只按当前会话用户写入，严格布尔 added，返回与查询一致的单项。无需管理权限。匿名及待审核 401，类别或正文非法 422，未知和不可读均 404，工作区关闭时上传项 404、原生仍可操作。
- 选用 Concurrency、Error handling。两类各自按删除的写锁规则复核读权，多次添加只有一条记录，多次移除无残留。交错删除、撤权与添加，删除后不留孤儿，重用原生 ID 不继承，旧请求不得写入同名重建的脚本包。写入失败保留原状态。覆盖两种会话共享配置。
- 选用 Resource limits、Legacy compatibility。沿用中心轻量投影，不读取正文或 ZIP。隔离同键类别与其他用户。个人关闭跨移除再添加保留，失权隐藏、恢复后原选择可见。移除不影响默认资格，不改变全局启停、授权和发布。核对个人列表和内部清单。
- 选用 Documentation。同步路由快照和决策，执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。未选 Config、File IO、Release。沿用已有配置和存储，无依赖和部署改动，卡片操作另做。

## 14. [webui] 发布与撤回脚本包

- [x] 14.1 实现 `POST /api/v1/ocu/skills/{name}/publish`，按所有权、管理资格和分享权限原子改变通配授权，按删除同样的顺序保护创建标识。用 `make test-backend` 验证。管理员和预置员工所有者开关幂等，缺分享权限可撤不可新发，具名授权保留。非法或无权请求、提交失败及并发删除无部分写入；A 发布后 B 未添加时其注册清单不含该包。

归属：上传发布

前置：10

规格：`ocu-uploaded-skills`、`ocu-skill-registry-api`

现状：只有管理员能整组改授权。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 两方向是同一目标状态接口，缺任一方向无法撤回或重试。

**#1296 验证范围**（任务 14.1）

- 选用 API、Schema、Auth。真实 POST `/{name}/publish` 只接受必填严格布尔 published，成功 200 返回存储后的 {name,published}，非法或缺字段 422。管理员不依赖读取绕过，员工需拥有包及 `workspace.skills`，发布还须两项技能分享权限，任缺其一仍可撤回。匿名和待审核 401，缺管理权或可读非所有者 403，不可见、缺失、工作区关闭 404。
- 选用 Concurrency、Error handling。复用名称锁与创建标识，发布只补一条 `user:*:read`，撤回清除公开通配。双向重复调用幂等，保留具名用户及组授权、包、归属、标识、个人添加和关闭。验证提交失败完整回滚，删除后无孤儿授权，重建后迟到请求不影响新包。
- 选用 Legacy compatibility、Resource limits。保留管理员 access 和现有上传限制，员工发布后另一员工可读但未添加不进入内部清单。操作不读取 ZIP，不泄露授权列表。同步路由快照。
- 选用 Documentation。同步说明与决策，运行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、File IO、Release。不改配置、文件、依赖、原生技能或员工上传。

## 15. [webui] 允许所有者管理脚本包显示名

- [x] 15.1 为持有管理资格的所有者开放显示名修改和清空，管理员仍返回管理项，员工仅收 `{name,description,display_name,enabled}`。用 `make test-backend` 验证。32 字边界、空白、非法字符、缺键、无权与未找到按契约拒绝或清空，成功不改 ZIP、英文名、创建标识或授权；并发删除重建不误改新包。

归属：上传标签

前置：8,10

规格：`ocu-uploaded-skills`

现状：显示名只能由管理员修改。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 校验与分角色响应同属显示名接口。

**#1297 验证范围**（任务 15.1）

- 选用 API、Auth、Schema。现有 display-name 接口支持管理员及具备管理资格的员工所有者。管理员保留管理项，员工只收 name、description、display_name 和实际 enabled。匿名与待审核 401，可读非所有者和失权所有者 403，不可见、缺失、工作区关闭 404。拒绝不写入。
- 选用 Error handling、Resource limits。验证 32 字、竖线、首尾空白、空串与 null 清空，超长或非法字符 400，缺键与类型错 422，保留原校验细节。成功只改显示名，不读 ZIP，保留英文名、创建标识、内容、摘要、归属、授权、时间、添加和关闭。内部清单不带标签。
- 选用 Concurrency、Legacy compatibility。沿用名称锁，等待中失权、删除重建和提交失败不误写。覆盖两种会话共享配置、普通替换保留显示名，删除重建重置，原管理员客户端兼容。
- 选用 Documentation。更新直接说明及决策。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。未选 Config、File IO、Release，不改文件、部署、依赖和界面。

## 16. [webui] 对齐原生技能的运行时读取资格

- [x] 16.1 统一原生手选、提及和智能体绑定在实际注入前的读取与全局激活判断。仅管理员且读取绕过开启时扩大本次原生读取范围，保留旧详情和 `view_skill` 兼容路径。用 `make test-backend` 验证。由请求入口向受控模型端检查正文与清单。无具名授权的管理员在绕过开启时能使用员工私有原生技能，关闭后不能，普通员工始终隔离；全局停用对三种来源都不注入。未添加但可读的原生绑定仍按规则注入。

归属：聊天原生注入

前置：12

规格：`webui-skill-center`、`webui-agent-uploaded-skill-bindings`

现状：原生注入按用户 ID 查权限，未考虑技能中心适用的管理员读取绕过。

Suggested fixture level: expanded - 聊天共享入口与读取权限

Minimal mergeable slice: atomic: 手选、提及与绑定共用注入前的同一次批量读取，不能分设权限。

**#1298 验证范围**（任务 16.1）

- 选用 API、Auth。通过真实聊天请求入口到受控模型端，分别检查手选、提及和智能体绑定三种来源。仅当调用者是管理员且读取绕过开启，或本人拥有或获读授权，且原生技能全局启用时才注入。管理员绕过关闭、无授权员工、失权或未知项、停用技能不出现在正文和清单。
- 选用 Shared state、Resource limits、Legacy compatibility。保留三来源一次批量读取、排序去重与提及优先。提及或不用内置工具时注入正文，其余进入原生清单。验证管理员绑定不向员工传播权限，可读但未添加的原生绑定仍可用，不写授权或个人添加。旧详情与 `view_skill` 保持独立兼容规则，不改变脚本包。
- 选用 Error handling、Documentation。保留原有非法元数据与提及清理，记录资格边界。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。
- 未选 Config、Schema、File IO、Release。使用原有设置和字段，无文件读写、持久化结构或依赖变动。前端手选集合与草稿另做。

## 17. [webui] 用创建标识和摘要约束内部注册下载

- [x] 17.1 内部 `user-config` 按一致快照把有效项的 `generation` 与授权、所有者、描述和摘要关联，不得把旧授权拼到新包。内部 ZIP 下载要求 `generation` 与 `zip_sha256` 查询参数，两者和字节从同一存活记录核对。用 `make test-backend` 验证。工作区关闭 404，密钥失效先返回空 401；认证后包缺失 404，存活包参数缺少、重复、非法或过期 409 且无字节；并发重建时旧读者不得拿到新标识或内容，同名同字节重建拒绝旧标识，替换拒绝旧摘要。同批更新内部路由和显示名测试的字段断言、Hurl 清单捕获与下载、代理拒绝夹具，禁止裸名称重试，浏览器下载不变。

归属：内部注册表协议

前置：7,8,10

规格：`ocu-uploaded-skills`、`ocu-skill-registry-api`、`ocu-skill-cache-safety`

现状：内部清单只给摘要，旧客户端可按名称下载不同的一代。

Suggested fixture level: expanded - 内部认证、文件读取与部署兼容

Minimal mergeable slice: atomic: 清单、下载及现有内部调用方必须同时使用相同的身份对，否则私有重建仍可泄漏。

**#1299 验证范围**（任务 17.1）

- 选用 API、Schema、Auth。内部清单只为实际可用项增加 generation（独立 UUID 的 32 位小写十六进制），保留 64 位小写 zip_sha256、名称、描述和类别，未知邮箱为空。工作区关闭 404，内部密钥缺失或错误先返回空 401，不查包。通过认证后缺失或仅占用返回 404，存活包缺参、重复、空值、长度不符、大写、非法或过期任一参数均 409 且不返回 ZIP。匹配时 200 application/zip，核对实际字节和摘要。
- 选用 Concurrency、Resource limits、Error handling。真实并发交错清单、下载与删除重建，授权、个人可用性、创建标识及元数据来自同一快照，不读 ZIP。旧读者不得获新包信息。下载在同一快照校验两参数及字节来源，同字节重建拒旧标识，原地替换拒旧摘要。缺占用存量包按真实创建者补齐，不拼接旧授权。
- 选用 Legacy compatibility、Release、Documentation。更新内部路由及显示名测试、Hurl 捕获与下载、代理拒绝和验证矩阵。运行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make smoke-proxy`、`make doc-gate`、`make decisions-verify`。记录两仓须配套升级，不降级为按名下载，未验证真实 OCU 客户端。
- 未选 Config、File IO。沿用已有开关和数据库字节，无本地路径或配置修改。浏览器下载、OCU 缓存实现和部署不在本组。

## 18. [ocu] 按创建标识隔离注册表下载、缓存和挂载

- [x] 18.1 在 OCU 解析配置、内存和磁盘回退、下载、解压、缓存索引及挂载中使用 `(generation,name)`。只接受合法名称、32 位小写十六进制创建标识及 64 位小写十六进制摘要，下载携带这两个参数并在发布前比对实际 SHA。用 OCU 仓库 `AGENTS.md` 的 Unit tests (no Docker) 命令验证。宿主目录 `generations/{generation}/{name}`，只读容器路径不变；忽略旧格式，无跨代回退及无参重试，失配或 409 不发布，离线只回退同代。保留普通替换的原地更新和原 ZIP 拒绝用例，后者提供匹配摘要以确实触及解压校验。用相同名称和不同创建标识并发刷新，不得发布未经核验的索引或挂载无对应记录的目录。成功的新清单优先于旧离线记录。

归属：OCU 技能缓存

前置：无

规格：`ocu-skill-registry-api`、`ocu-skill-cache-safety`

现状：同名包共用宿主目录，客户端仅凭名称取回 ZIP，旧挂载可能得到新私有包。

Suggested fixture level: expanded - 持久缓存、文件完整性和挂载边界

Minimal mergeable slice: atomic: 旧目录不应再被任一入口读写。生产者、缓存键和卷源必须随同一次切换生效。

**#1300 验证范围**（任务 18.1）

- 选用 API、Auth、Schema。OCU 从在线配置、内存、磁盘及直接调用仅接受合法名称、32 位小写十六进制 generation 与 64 位小写十六进制 zip_sha256。下载携带这对参数，不按名重试。无效、缺字段及尾随换行不得进入提示、下载或挂载，不影响内置项。
- 选用 File IO、Concurrency。缓存索引、容器外缓存与宿主源均按 (generation,name) 隔离，容器内保持 `/mnt/skills/user/{name}` 只读。并发交错同名两代，旧下载晚到也不能覆盖新包或丢索引。原地替换保留目录 inode，同字节重建后再修改也不能改动旧挂载。
- 选用 Error handling、Legacy compatibility、Resource limits。下载先验证实际摘要，再执行原有 ZIP 限额和路径拒绝测试。失配、404、409 不发布。无匹配记录或仅旧格式不得挂载，离线最多回退到同用户同代已验证目录，新清单明确移除优先于旧记录。验证刷新失败不发布半成品。
- 选用 Release、Documentation。OCU 运行其 AGENTS.md 的 Unit tests (no Docker) 及结构检查，审查镜像复制范围。两仓须配套使用，旧挂载集成另见第 21 组。未选 Config，不增加配置或修改 WebUI 接口。

## 19. [ocu] 编码动态技能清单并标明边界

- [x] 19.1 动态清单根元素下一行输出 `<!-- ocu-skill-list: escaped -->`。沿用原截断顺序，先把 XML 1.0 不可表示的字符换成 U+FFFD，再转义动态文本；不改变 ZIP 校验。用 OCU 仓库 `AGENTS.md` 的 Unit tests (no Docker) 命令验证。标签、实体、换行、伪条目和 U+0001 描述与正常绑定并存时仍能解析，真实条目不增减；用户路径、视频、视觉过滤和无邮箱模板兼容。

归属：清单生成

前置：无

规格：`ocu-skill-mention`

现状：提示中的描述按原文拼接，可能被误作清单结构。

Suggested fixture level: expanded - 跨仓运行契约和兼容性

Minimal mergeable slice: atomic: 标记只能与可信编码一起发出，不能让旧内容误获信任。

**#1301 验证范围**（任务 19.1）

- 选用 API、Schema、Error handling。动态清单根元素下一行固定为 `<!-- ocu-skill-list: escaped -->`。用实际 XML 解析器验证文本中的标签、实体、多行、假边界或伪造技能不能增减条目。U+0001、孤立代理码点等 XML 1.0 禁用字符替为 U+FFFD，合法字符保留。所有动态字段都按 XML 文本编码。
- 选用 Resource limits、Legacy compatibility。先按原 300 字符限制截断描述，再替换非法码点并转义。验证空列表、边界长度、真实第二个包的名称及完整用户路径，视频和视觉筛选、无邮箱静态模板、子智能体纯文本及上传原文保持兼容。
- 选用 Release、Documentation。OCU 执行 AGENTS.md 的 Unit tests (no Docker) 和结构检查。记录动态标记与编码契约，生产者先行，绑定消费由第 20 组接续。
- 未选 Config、Auth、File IO、Concurrency。沿用已有身份、授权、缓存和 ZIP 规则，不改存储、上传、选择或部署。

## 20. [ocu] 消费本次清单中的智能体脚本包绑定

- [x] 20.1 仅对 `__model__.info.base_model_id` 为非空非纯空白字符串的智能体，在成功注入时读取 `__model__.info.meta.ocuSkills`。只认唯一标记清单的直接子项和精确用户路径，显式优先且同名一次。用 OCU 仓库 `AGENTS.md` 的 Unit tests (no Docker) 命令验证。相同有效数组下普通大模型（含自带或全局默认元数据）只保留用户点名。缺失、旧版、畸形、伪造、错路径、非数组或未注入不推断；保留多模态和历史标记、视频与跨用户缓存隔离。

归属：Computer Use filter

前置：19

规格：`ocu-skill-mention`、`webui-agent-uploaded-skill-bindings`

现状：filter 只为最后一条消息显式点名追加指令。

Suggested fixture level: expanded - 跨仓运行契约和兼容性

Minimal mergeable slice: atomic: 推断与显式点名共用同一指令序列，分开会重复插入。

**#1302 验证范围**（任务 20.1）

- 选用 API、Schema、Auth。仅保存聊天成功注入后，按本次 OCU 提示唯一独立成行、有正确标记和结构的 XML 清单推断绑定。仅限 info.base_model_id 为非空非纯空白字符串的智能体。对 info.meta.ocuSkills 数组逐项校验完整英文名和同一直接条目的精确用户路径。普通模型及其默认元数据、错误类型、错路径、内置项、伪条目、用户和原系统消息都不能触发。
- 选用 Error handling、Resource limits。缺失、旧格式、重复边界、畸形结构等不推断。空消息、未注入、临时聊天、请求失败保持既有行为。测试使用第 19 组实际生成的清单，包含非法字符归一化与伪标记描述，另一个真实技能仍可识别。
- 选用 Shared state、Legacy compatibility。最后用户消息显式点名优先，按出现顺序，之后按绑定顺序追加独立措辞，跨来源同名一次。保留历史消息标记改写、多模态非文本、原生提及、工具和视频行为。共享缓存不改写，验证不同用户和智能体隔离。
- 选用 Release、Documentation。保持独立加载的 filter 兼容性，更新直接说明，运行 OCU AGENTS.md 的 Unit tests (no Docker) 和结构检查。未选 Config、File IO。不得新增挂载、自动添加或改 WebUI 绑定保存。

## 21. [ocu] 验证同名重建后旧挂载的隔离

- [x] 21.1 用真实临时目录和两个用户的受控注册表响应（含本人、未添加、添加、关闭、撤权）验证 OCU 挂载隔离。用 OCU 仓库 `AGENTS.md` 的 Unit tests (no Docker) 命令验证。B 挂载 A 公开的第一代，A 删除并同名私有重建后再次缓存；检查旧挂载源目录、离线清单和旧下载均不能获得第二代内容。覆盖同字节重建、管理员接管和普通同代替换，确认新容器只有有效项，目标 `/mnt/skills/user/{name}` 保持只读。证据限目录与卷参数，不宣称测试了运行中容器。

归属：挂载契约

前置：18

规格：`ocu-skill-cache-safety`、`ocu-skill-registry-api`、`ocu-uploaded-skill-preferences`

现状：WebUI 注册表和 OCU 挂载各自验证，缺少个人安装选择的交接证明。

Suggested fixture level: expanded - 跨仓运行契约和兼容性

Minimal mergeable slice: atomic: 同一清单必须在新容器卷参数处验收，单看提示不证明挂载。

**#1303 验证范围**（任务 21.1）

- 选用 API、Schema、Auth。用受控注册表响应模拟所有者 A 和读者 B，覆盖本人、未添加、已添加、个人关闭、撤权，核对真实解析、缓存与创建容器的卷参数。只替换外部注册表传输和 Docker 依赖，不替换缓存与挂载逻辑。
- 选用 File IO、Shared state。使用真实临时目录和有效 ZIP。B 曾挂载的首代源目录在 A 删除并同名私有重建、管理员接管、同字节重建再替换后均不出现新内容。普通同代替换保留目录身份。新容器仅得到该用户有效项，容器路径 `/mnt/skills/user/{name}` 且只读。
- 选用 Error handling、Legacy compatibility。验证离线旧清单、旧下载请求及成功移除后的状态，不允许跨代或按名称重试。对照旧实现先跑红，执行 OCU AGENTS.md 的 Unit tests (no Docker) 和结构检查。
- 未选 Config、Resource limits、Release、Documentation。本组仅测试和必要夹具，沿用原 ZIP 限制，未修改配置、生产代码或部署说明。证据限真实目录与 Docker 卷参数，不涉及运行中容器。

## 22. [webui] 固定已经合并的 OCU 清单与 filter 版本

- [x] 22.1 仅在 OCU 生产清单、filter、创建标识下载及挂载隔离合并后，固定含上述变化的完整 OCU 提交并核对取件。用 `make verify-ui-ocu` 验证。按固定版本载入真实 filter，既有点选和视频用例通过；取件沿用固定版本校验，缺失即失败。实际注册交接另验。

归属：OCU 固定版本

前置：17,20,21

规格：`ocu-skill-mention`、`ocu-skill-cache-safety`、`ocu-skill-registry-api`

现状：WebUI 验证使用既有固定 OCU 提交。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 固定值及同一取件契约的校验必须匹配。

**#1304 验证范围**（任务 22.1）

- 选用 Config、Release。核对 OCU 合并记录与祖先关系，`constraints.yaml` 的 ocu_checkout.sha 指向合入 #1300–#1303 的完整 40 位提交。固定取件需实际含生产技能管理器及 Computer Use filter，CI 和本地保持共用一个来源。
- 选用 File IO、Error handling。确认按固定提交取出的两个 filter 与提交中的 Git 对象一致，缺少提交或目标文件应明确失败，不能退回工作目录或 HEAD。保留历史设计记录的原始基线。
- 选用 API、Legacy compatibility。执行 `make verify-ui-ocu`，真实加载固定 filter，验证手选和视频开关，桌面截图及零意外错误。注册表真实交接由第 23 组验证。
- 选用 Documentation。记录跨仓版本与第 18–21 组证据，执行 `make doc-gate`、`make decisions-verify`。未选 Schema、Auth、Concurrency、Resource limits。仅切换验证所用版本，不改授权、缓存、协议字段、依赖或部署。

## 23. [webui] 用固定 OCU 客户端验证真实注册表交接

- [x] 23.1 从 WebUI 固定的 OCU 提交载入真实技能管理器，在隔离临时缓存中对接本地 WebUI 测试注册表。用 `make test-backend` 的跨仓契约用例验证。管理员创建私有包并仅定向授权给两名员工，未添加者无挂载，已添加者下载与摘要相符。删除并私有重建后旧标识被拒，旧目录不含新内容；缺固定提交必须失败。只使用测试身份，不泄露密钥。

归属：跨仓注册表验收

前置：13,17,22

规格：`ocu-skill-cache-safety`、`ocu-skill-registry-api`、`ocu-uploaded-skill-preferences`

现状：两仓各自的协议测试不能证明请求参数与 WebUI 返回值相容。

Suggested fixture level: expanded - 固定版本、内部身份和宿主机缓存交接

Minimal mergeable slice: atomic: 同一受控会话串接真实清单、下载和卷源，拆开将丢失两端实际身份的一致性证明。

**#1305 验证范围**（任务 23.1）

- 选用 Config、Release、Error handling。测试按 `constraints.yaml` 的完整提交从 OCU Git 对象取出生产 skill_manager，缺提交或模块须明确失败，不用本地 HEAD 或复制客户端。先用缺固定版本或旧版不兼容的对照证明测试会失败。
- 选用 API、Auth、Schema。真实本地 WebUI 数据库、授权及内部注册路由对接受控测试身份和固定客户端。管理员上传初始私有包，仅向两名员工定向授权，其中一人添加。验证未添加用户无该挂载，已添加用户的 ZIP 下载携带清单身份对且字节摘要相符。不记录或输出凭据。
- 选用 File IO、Shared state、Legacy compatibility。使用隔离临时目录，核对实际解压内容及只读卷源。同名删除并私有重建后旧标识返回 409 且不含 ZIP，新私有内容不能进入旧目录，旧用户新清单不再列出。临时服务和测试记录须清理。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`。
- 未选 Resource limits、Documentation。纯跨仓契约测试，不改生产端、额度或部署，不启动真实容器。

## 24. [webui] 支持员工上传和同名替换

- [x] 24.1 在个人可用判定、添加接口和两仓创建标识联调完成后，开放持有 `workspace.skills` 的员工上传。身份与权限先于读包，沿用大小、保留名、路径和内容校验。用 `make test-backend` 验证。本人首传、替换、同名重建成功；管理员代替换不改归属。非所有者覆盖、重建、同邮箱新账号抢名及首次竞争败方 409；401、403 不读包，400、413 不写，OCU 关闭 404。员工上传发布后未添加者（含有读取绕过的管理员）不获启用，添加后才进入清单。

归属：上传入口

前置：8,13,14,23

规格：`ocu-uploaded-skills`、`ocu-uploaded-skill-preferences`、`ocu-skill-registry-api`、`webui-skill-center`

现状：上传入口只接受管理员。

Suggested fixture level: expanded - 共享 API、权限或事务边界

Minimal mergeable slice: atomic: 员工入口与防止非本人覆盖是同一授权边界。

**#1306 验证范围**（任务 24.1）

- 选用 API、Auth、Resource limits。真实 POST 上传入口先验身份与 `workspace.skills`，匿名和待审核 401，只有导入权或无管理资格 403，均不读取请求体。工作区关闭 404。保留管理员操作、流式 50 MB 限制、保留名、路径和 ZIP 内容验证，400/413 不落库。
- 选用 File IO、Concurrency、Error handling。本人首传与重建默认私有，原地替换保留创建标识与个人状态。管理员代替换不转移归属。其他人无论是否可读均不能覆盖或抢占保留名，同邮箱新账号不能继承。竞争首传一次 200、一次 409，不泄露原主，不改赢家数据。失败完整回滚。
- 选用 Legacy compatibility、Release。核对 #1305 的跨仓验证已合入。员工发布后未添加的他人（含开启绕过的管理员）不能进入启用清单，添加后才进入。管理列表和定向授权仍限管理员，服务端不开放其他管理权限。
- 选用 Documentation。同步权限、上传说明及决策。执行 `make test-backend`、`make coverage-gate PART=backend`、`make lint-scoped`、`make smoke`、`make doc-gate`、`make decisions-verify`。未选 Config、Schema，无新配置、表结构或依赖。上传界面和部署不在本组。

## 25. [webui] 验证网关与内部技能清单隔离

- [x] 25.1 用本地网关演练一位读者在添加、关闭和移除时的清单与下载边界，保留内部路径拒绝证据。用 `make smoke-proxy` 验证。浏览器能按权限下载，不能经代理使用内部密钥路由，直连 WebUI 的测试内部查询仅返回有效项，撤权后再读不可见，测试自行清理。

归属：网关回归

前置：10,11,13,14,17,24

规格：`ocu-skill-registry-api`、`ocu-uploaded-skills`、`ocu-uploaded-skill-preferences`

现状：现有代理冒烟只覆盖旧内部身份与默认公开流程。

Suggested fixture level: expanded - 内外访问的权限边界

Minimal mergeable slice: atomic: 同一网关请求链的内外身份对照才可排除旁路。

**#1307 验证范围**（任务 25.1）

- 选用 API、Auth、File IO。用 `make smoke-proxy` 让同一普通读者仅凭会话经本地 nginx 获取定向授权的原始 ZIP，校验内容。无权时为 404 且不返回 ZIP。保留直连错密钥 401、代理两个内部路径均为 nginx 404 和原用户列表的正例。
- 选用 Shared state。读者有权但未添加、添加、关闭、再启用、移除、重新添加、撤权后，逐步直连本地 WebUI 以内部身份读取该用户的 user-config。只在已添加、启用且有权时出现本包一次，核对创建标识和摘要。关闭或移除不影响仍获授权时的会话下载。保留其他合法条目。
- 选用 Legacy compatibility、Error handling。保留网关原有场景、用户和哨兵。成功及失败只清理本轮数据，失败不得泄露凭据，清理出错要报错。以 `make test-smoke-cleanup` 和 `make smoke-proxy` 验证。
- 选用 Documentation。验证矩阵说明命令和证据边界，用 `make doc-gate` 验证。不选 Config、Schema、Resource limits、Release。沿用固定网关、本地环境和现有数据契约，不修改生产部署、容量策略、缓存或旧挂载。

## 26. [webui] 验证员工脚本包从发布到个人启用

- [x] 26.1 用 `make smoke` 验证员工 A 首传、发布、B 下载并添加、个人关闭、撤回和清理。核对浏览器会话、内部清单中的创建标识和摘要、带双参数的内部下载与拒绝。夹具独占本轮名称，区分名占用与未清理记录，连续运行两次均成功。

归属：注册表冒烟

前置：8,9,10,11,13,15,17,24

规格：`ocu-uploaded-skills`、`ocu-skill-registry-api`、`ocu-uploaded-skill-preferences`

现状：管理员冒烟已验证内部下载，尚缺员工发布后由另一员工添加的流程。

Suggested fixture level: expanded - 跨身份读写与清理

Minimal mergeable slice: atomic: 跨身份、跨端点的单次冒烟用于证明各自路由单测不能覆盖的数据传递。

**#1308 验证范围**（任务 26.1）

- 选用 API、Auth、Shared state。在同一环境连续两次 `make smoke`。用两个普通员工会话。A 首传私有包，B 下载 404。A 发布后 B 可下载原件，添加前不在 B 清单，添加后出现一次，个人关闭后消失，仍能下载。重新启用后 A 撤回，B 的新清单和下载均失权。区分个人关闭与发布撤回。
- 选用 File IO、Schema。校验会话下载的原 ZIP、B 内部清单中本包的 32 位小写十六进制创建标识与真实 SHA-256。内部下载使用清单给出的双参数，字节一致。无内部身份 401，缺失或错误参数 409，删除后 404，拒绝不得返回 ZIP。
- 选用 Error handling、Legacy compatibility。保留管理员 Hurl 和本地独立冒烟、私密凭据传递及失败退出。员工夹具使用本轮独占名，冲突不得接管，成功或中断只清理本轮创建的对象。核对包、个人状态和授权无残留，按契约单独核验名称占用，不把占用误判为有效包。以配套失败测试、`make test-harness-seed` 和上述两次冒烟验证。
- 选用 Documentation。更新验证矩阵并执行 `make doc-gate`。不选 Config、Resource limits、Release，沿用开发环境、包体限制和依赖。浏览器页面、OCU 客户端和旧挂载不在此组验收范围。

## 27. [webui] 去除技能列表的批量导入导出入口

- [x] 27.1 去除技能列表的批量导入导出和 Markdown 文件导入交互，删除仅供这些入口使用的监听与客户端代码。用 `make verify-ui` 验证。原按钮和文件选择不再触发旧动作，在线创建、编辑和其余列表操作仍可达；不改后端接口。

归属：原生列表

前置：无

规格：`webui-skill-center`

现状：旧列表提供克隆、排序、导入导出和快捷删除等入口。

Suggested fixture level: compact - 精简页面本地入口，不改后端协议

Minimal mergeable slice: atomic: 按钮、文件选择和拖放都能进入同一旧导入导出流程，必须一并移除。

**#1309 验证范围**（任务 27.1）

- 选用 File IO、Legacy compatibility。用 `make verify-ui` 在桌面进入含自有条目的技能列表。管理员也看不到列表级导入、批量导出及对应文件选择，投放 JSON 或 Markdown 不产生技能写入、编辑草稿或导出下载。核对在线创建、已有条目编辑及其余列表操作仍可达，保留权限判断。留存截图，无意外控制台或页面错误。
- 检查专用文件输入、处理器和无调用者的批量客户端已删除，保留单项导出及其他条目动作、共享编辑器的 Markdown 解析、其他工作区和后端。执行 `make test-frontend`、`make typecheck`、`make lint-scoped` 和 `make anti-drift`。选用 Documentation，核对验证矩阵并运行 `make doc-gate`。
- 不选 API、Auth、Schema。本组仅移除本页旧交互，没有新的文件读写、路径处理或协议变化。不选 Config、Shared state、Resource limits、Error handling、Release，沿用既有环境、共享动作注册、限制和错误处理，不调整依赖。

## 28. [webui] 将原生技能的管理动作移到条目

- [x] 28.1 移除条目菜单的克隆、复制、额外导出、快捷删除与专属代码。直接展示有资格者的编辑、全局开关和需确认的删除。用 `make verify-ui` 验证。Shift 或点空白处不再直接删除，读者没有管理入口，取消确认保留条目，编辑、启停及确认后删除均生效。

归属：原生管理动作

前置：无

规格：`webui-skill-center`

现状：原生条目有克隆、复制、额外导出和快捷删除等入口。

Suggested fixture level: expanded - 既有管理权限和删除交互

Minimal mergeable slice: atomic: 移除旧菜单时必须同时接住写者的正常操作，避免管理中断。

**#1310 验证范围**（任务 28.1）

- 选用 Auth、API。用 `make verify-ui` 验证管理员或有工作空间管理权限且拥有条目或写授权的员工可直接编辑、全局启停和删除。只读者即使能进技能页也没有这些入口，不能点行或用键盘进入管理。保持后端鉴权和路由不变。
- 选用 Shared state、Error handling。桌面验证编辑保存、停用和再启用后读取服务端结果。Shift、点击空白或取消确认不发送删除，确认只删除目标一次，刷新后核对结果。失败给出提示，不能误报成功、留下错误开关状态或重复提交。保留其他条目和取消时的授权与个人状态。
- 选用 File IO、Legacy compatibility。删除旧菜单、克隆与复制、单项额外导出、快捷删除和专用监听、草稿传递。保留在线新建、编辑器解析、搜索排序分页和任务 27 的文件反例。用 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make anti-drift` 和上述浏览器验证，附桌面截图及无意外控制台和页面错误的证据。
- 选用 Documentation。同步验证矩阵，执行 `make doc-gate`。不选 Config、Schema、Resource limits、Release。沿用既有部署、数据格式、容量及依赖，只按门禁要求收紧已下降的错误上限。

## 29. [webui] 收敛技能列表的查询控制

- [x] 29.1 移除旧列表的附加筛选、排序和对应本地状态，保留搜索、翻页和创建。用 `make verify-ui` 验证。搜索、清空查询和切页可达，不再提交未显示的额外筛选或排序选项。

归属：列表检索

前置：无

规格：`webui-skill-center`

现状：原生列表使用额外筛选和排序控件。

Suggested fixture level: compact - 只改变列表本地检索交互

Minimal mergeable slice: atomic: 筛选控件与实际发出的查询参数必须一致。

**#1311 验证范围**（任务 29.1）

- 选用 API、Shared state。用 `make verify-ui` 在本地预置其他工作区的 `workspaceViewOption`，技能页不展示额外筛选排序，不读写此偏好。核对实际旧列表请求只含页码和可选搜索词，翻页保留搜索词，改词或清空回到第 1 页，保留最新读取生效和每页 30 项。
- 选用 Legacy compatibility、Error handling。保留创建、管理、空结果和读取失败重试，沿用原生数据源。核查 `getSkillItems` 的工作区计数、聊天斜杠命令与技能选择调用方不受影响。运行 `make test-frontend`、`make typecheck`、`make lint-scoped` 和 `make anti-drift`。
- 选用 Documentation。核对验证矩阵，`make doc-gate`，桌面截图，浏览器无意外页面或控制台错误。不选 Auth、Schema、Config、File IO、Resource limits、Release，沿用权限、返回结构、部署、容量和依赖，无文件操作。

## 30. [webui] 让原生编辑器保存与发布分离

- [x] 30.1 在原生创建和编辑中以明确的 `published` 布尔值提交变更，普通内容更新省略授权与公开意图。仅管理员可通过对话框主动调整定向授权。用 `make verify-ui` 验证。新建、协作编辑、撤回与重开均匹配存储结果，发布动作仅提交 `published`，普通保存不发整表。编辑期间管理员增撤具名授权不被覆盖；失去分享权限不能重新公开，普通保存不重开停用项，失败保留输入。

归属：原生编辑器

前置：5

规格：`webui-skill-center`、`webui-agent-publish-controls`

现状：普通保存会重新激活，员工仍看到授权对话框。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 编辑器的可见开关和提交值必须一同受控。

**#1312 验证范围**（任务 30.1）

- 选用 API、Schema。创建默认私有，显式发布以内容和严格布尔 `published` 同次保存，更新未变更发布时省略 `access_grants` 与 `published`，不重置元数据、所有者或启停状态。管理员主动调整定向授权时才可传授权列表，两类意图互斥。核对请求体与存储回读。
- 选用 Auth、Shared state。用 `make verify-ui` 在桌面验证新建、协作者编辑、发布、撤回、重新打开与存储一致。保留管理员访问对话框并与开关同步，员工不可打开。管理员在编辑期间增撤的具名授权不能被内容保存或发布覆盖。管理者失去任一分享权限仍可撤回但不能重新公开。覆盖只读、停用内容编辑及会话内清单更新。
- 选用 Error handling、Legacy compatibility。失败保留内容与可重试意图，不把无效回执当成功，明确区分管理员定向授权与待保存选择。保留 Markdown 解析、编辑器输入和智能体已有授权调用。配套单测、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift` 和上述浏览器验证，提交截图且无意外控制台或页面错误。
- 选用 Documentation。核对验证矩阵并执行 `make doc-gate`。不选 Config、File IO、Resource limits、Release，不改后端、部署、文件读写、限额和依赖，不提前变更智能体发布流程。

## 31. [webui] 让技能页展示合并的全部与我的

- [x] 31.1 沿用技能页已有入口，以 `kind` 与 `key` 标识卡片，切换为合并查询、搜索和分页，标明两类、作者、发布和可用状态。仅「我的」标明来源，保留已有原生管理入口。用 `make verify-ui` 验证。默认全部，搜索和切换我的回到第一页，双重来源去重、跨类型同名不串；空态、错误、快速切换及跨 30 项分页有对照。

归属：中心列表

前置：6,12,13,27,28,29

规格：`webui-skill-center`

现状：技能页只列原生条目。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 合并页的筛选与卡片身份共同决定当前结果，必须一起切换。

**#1313 验证范围**（任务 31.1）

- 选用 API、Schema、Auth。技能页使用会话请求 `GET /api/v1/skill-center/`，卡片和操作以 `(kind,key)` 定位。用 `make verify-ui` 验证跨类型同键独立显示说明型和脚本包、名称和说明、作者、发布和个人可用状态。处理无作者、空说明、脚本显示名，不能把全局启用等同个人可用。只在“我的”列明适用的创建与添加来源，兼具两种来源的条目只出现一次。
- 选用 Shared state、Resource limits、Error handling。默认“全部”，用超过 30 项的查询核对分页、切换视图与改词回第 1 页。旧的成功或失败均不能覆盖最新卡片和总数，含防抖和快速切换；合法空态与失败重试区分，切换后不遗留旧标签下的数据。
- 选用 Legacy compatibility。保持原生创建、写权判断、编辑、启停、确认删除及失败恢复，脚本包不得触发原生动作，OCU 关闭仍可用原生。沿用工作空间守卫、聊天与其他页签，页签总数的统一刷新由任务 33 处理，不提前增加脚本包操作。执行配套单测、`make test-frontend`、`make typecheck`、`make coverage-gate PART=frontend`、`make lint-scoped`、`make anti-drift` 和上述浏览器验证。
- 选用 Documentation。同步验证矩阵和界面词条，`npm run i18n:parse`、`make doc-gate` 和 `make decisions-verify`，提交两种视图的桌面截图，无意外页面或控制台错误。不选 Config、File IO、Release，本组不改部署、文件处理或依赖。

## 32. [webui] 开放员工技能消费入口

- [x] 32.1 同步工作空间可见性、落点、两个导航入口与深链接，允许已验证员工进入中心，消费模式隐藏和阻止创建或编辑。用 `make verify-ui`（桌面浏览器）验证。无任何工作空间权限仅落在技能，有智能体权限仍优先智能体。直接打开编辑页无权被拒，其他页签、地址、插件条件不变。

归属：工作空间导航

前置：3,30,31

规格：`webui-workspace-tabs`、`webui-skill-center`

现状：没有 workspace.skills 时技能页签、侧栏和深链接被拦截。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 跨入口的同一页面守卫必须同时移除只读限制并保留写限制。

**#1314 验证范围**（任务 32.1）

- 选用 Auth、Shared state。已验证员工即使没有工作空间权限也能从侧栏和用户菜单进入 `/workspace`，只显示并落在 `/workspace/skills`。可直接打开技能页，OCU 关闭时保留原生内容。没有 `workspace.skills` 不显示管理操作，直接访问和站内切换至创建、编辑页都应拒绝，不能挂载编辑器或触发详情与写入。保留匿名及待审核限制。
- 选用 Legacy compatibility、Error handling。管理员和拥有智能体权限的员工优先进入智能体。核对五个原地址、顺序、当前标记和其他权限，提示词未授权仍返回首页，工具页签仍受插件条件控制。保留有技能管理资格者的原生创建和授权编辑。用权限组合单测、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend` 和 `make anti-drift` 验证。
- 选用 Documentation。同步验证矩阵，执行 `make doc-gate`、`make decisions-verify`，用 `make verify-ui` 核对两个入口、无权限员工和管理者的真实桌面导航及深链接，提交截图且无意外页面或控制台错误。授权组合可在浏览器会话边界投射，不修改环境全局权限。
- 不选 API、Schema、Config、File IO、Resource limits、Release。只改前端导航与页面守卫，不改后端授权、请求格式、插件配置、文件、限额或依赖。页签计数由任务 33 接续。

## 33. [webui] 用合并总数更新技能页签

- [x] 33.1 技能页签使用未筛选的全部可读总数，并在改变条目数量后刷新。用 `make verify-ui-ocu`（含两类技能）验证。搜索、我的、分页不改变总数，新增或删除后与全部查询一致，其他页签计数保持。

归属：页签计数

前置：12,31

规格：`webui-workspace-tabs`

现状：页签只统计原生结果。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 仅一个计数来源与失效条件。

**#1315 验证范围**（任务 33.1）

- 选用 API、Auth、Resource limits。技能页签只使用当前会话下无筛选 `view=all` 合并查询的 `total`。用 `make verify-ui-ocu` 覆盖原生和脚本包混合且跨 30 项，数字与全部可读项一致，不按当前页长度或是否启用计数。OCU 关闭保留原生。
- 选用 Shared state、Error handling。搜索、清空、“我的”、翻页和个人添加状态不改总数；同会话新增或删除后与最新全部查询一致，含在筛选中删除。验证旧响应不能盖过新结果，失败不能把局部条数伪装成总数，重读可恢复，身份变化不沿用上一用户的数字。
- 选用 Legacy compatibility、Documentation。保留列表当前视图、页码、搜索、其他页签计数和权限守卫。核查布局初始加载与技能页写入端，一并更新相关浏览器断言和验证矩阵。执行配套单测、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify` 和 `make verify-ui`，附桌面截图并核对无意外控制台与页面错误。
- 不选 Config、Schema、File IO、Release。沿用现有接口、开关、部署和依赖，不改变文件或数据结构，也不增加后续卡片操作。

## 34. [webui] 在技能卡片上添加与移除

- [x] 34.1 给可读卡片接入个人添加与移除。准确区分本人、公开默认、已添加和关闭状态，变更后刷新卡片与我的。用 `make verify-ui-ocu`（含两类技能）验证。消费用户可操作，移除默认资格不丢失，重复点击不竞争，失败展示原状态和错误，重开状态一致。

归属：个人添加界面

前置：13,31,32

规格：`webui-skill-center`

现状：发现他人技能还不能记录选择。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 同一用户选择必须能添加也能撤回。

**#1316 验证范围**（任务 34.1）

- 选用 API、Auth、Schema。用 `make verify-ui-ocu` 在无管理权限的已验证员工会话操作两类可读卡片。按种类和键发送 `PUT /api/v1/skill-center/{kind}/{key}/install`，请求体只有布尔 `added`。核对回执身份与选择，跨种类同键、其他用户和授权不变。
- 选用 Shared state、Legacy compatibility。非默认且未添加的可读项可添加，显式添加均可移除。本人或管理员公开的默认资格不因移除丢失，已关闭脚本包再添加仍关闭，停用的说明型不误报可用。仅“我的”展示来源。核对当前视图、搜索、分页、重开和未筛选总数，保留管理权限及已有个人设置与聊天缓存契约，不提前交付个人开关或聊天筛选。
- 选用 Error handling。重复点击只产生一次进行中的写入，拒绝时展示错误、状态不误改、可以重试。失权或回执不确定时重新核对，迟到结果不能覆盖新视图或新会话。用配套单测、`make test-frontend`、`make typecheck`、`make coverage-gate PART=frontend`、`make lint-scoped`、`make anti-drift` 和 `make verify-ui`（含两类技能的 OCU 套件）验证。
- 选用 Documentation。同步验证矩阵与适用词条，执行 `make doc-gate` 和 `make decisions-verify`，保存桌面截图，无意外页面及控制台错误。不选 Config、File IO、Resource limits、Release，沿用接口、分页限制、部署与依赖，不接入文件操作。

## 35. [webui] 下载说明型技能

- [x] 35.1 在可读卡片提供单项 SKILL.md 下载，使用详情原文和单一 YAML 头，保留正文与额外字段。用 `make verify-ui`（桌面浏览器）验证。无导出权限和停用项均可按读权限下载。前置头、引号、换行、无头和非法头均能核对文件内容；读取失败无空文件。

归属：原生下载

前置：31,32

规格：`webui-skill-center`

现状：只能走原生导出流程。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 以一个下载文件同时证明数据读取与序列化正确。

**#1317 验证范围**（任务 35.1）

- 选用 API、Auth、Shared state。仅说明型卡片使用当前会话按键读取 `GET /api/v1/skills/id/{id}`。无导出权限、只读、未添加、全局停用仍可按读权限下载。失权、读失败、回执不符或旧会话不得落盘，当前失败有提示。保持发布、授权、添加、启停不变，同名脚本包不触发原生详情。
- 选用 Schema、File IO、Resource limits。产出 UTF-8 `SKILL.md`。仅合并起始处有效的 YAML 映射头，以存储名称、描述覆盖同名字段，保留其他字段和原始正文；无头、无效头或未闭合内容整体作为正文保留。核对引号、换行、Unicode、空描述、嵌套字段、分隔线与行尾，不执行元数据或无界展开别名。
- 选用 Error handling、Legacy compatibility。用 `make verify-ui` 桌面实取下载文件并核对内容、拒绝时无下载。保留编辑器解析、个人添加与管理、后端接口与脚本包边界，不恢复批量操作。执行配套单测、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`。
- 选用 Documentation。同步验证矩阵，`make doc-gate`、`make decisions-verify`，交付桌面截图，无意外控制台或页面错误。不选 Config、Release，沿用现有依赖和部署配置。

## 36. [webui] 下载脚本包原件

- [x] 36.1 为可读包接入会话 ZIP 下载，处理无权、网络失败和浏览器资源释放。用 `make verify-ui-ocu`（隔离浏览器栈）验证。未添加或关闭可下载原始字节，英文附件名和 SHA 正确，无权后不落盘，不读取内部接口。

归属：脚本包下载

前置：11,31

规格：`ocu-uploaded-skills`、`ocu-uploaded-skill-ui`

现状：无用户下载入口。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 只涉及一种二进制附件的完整下载路径。

**#1318 验证范围**（任务 36.1）

- 选用 API、Auth、Shared state。只读员工无需管理权限，未添加或个人关闭时均能用当前会话读取 `GET /api/v1/ocu/skills/{name}/download`。核对请求不走内部接口、不写入状态，离开页面或换账号后迟到响应不触发下载。撤权返回 404，无文件。
- 选用 File IO、Schema、Resource limits。用有中文显示名的真实上传包，核对实际下载名为英文键加 `.zip`、文件字节与上传原件的 SHA-256 一致。保留二进制内容，不解包。验证对象 URL 用后释放。
- 选用 Error handling、Legacy compatibility。网络失败、空文件或错误附件响应不落盘，当前用户收到提示并可重试。保持同键说明型技能下载、个人添加和开关、已有 JSON 接口行为。用前端单测和 `make verify-ui`（包含 `make verify-ui-ocu` 的隔离浏览器验证）核对，交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵。运行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 Config、Release，沿用当前部署和依赖，不改变后端下载协议。

## 37. [webui] 在中心发布或撤回技能

- [x] 37.1 卡片按类别提交发布意图。原生 `access/update` 只传 `{published}`，不回送旧的整表授权；脚本包调用专属发布接口。用 `make verify-ui-ocu` 验证。同键两类不串，发布期间管理员增撤具名授权保持，原生请求只含发布意图，缺分享权限可撤不可重开；拒绝、错误或返回状态不符均按存储结果回退。

归属：中心发布开关

前置：5,14,31,32

规格：`webui-skill-center`、`ocu-uploaded-skills`、`ocu-uploaded-skill-ui`

现状：中心尚不能直接更改两类技能的公开状态。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 同一发布控件必须区分同键条目的授权类型，否则会改错资源。

**#1319 验证范围**（任务 37.1）

- 选用 API、Schema、Shared state。说明型按键 POST 到 `/api/v1/skills/id/{id}/access/update`，脚本包按英文键 POST 到 `/api/v1/ocu/skills/{name}/publish`。两者仅传布尔 `published`。在同键卡片分别发布、撤回，核对请求、存储及管理员在此间增撤的具名授权，互不串写。不改变添加、个人开关和全局启用。
- 选用 Auth、Legacy compatibility。仅管理员和有管理权的员工可操作，原生兼容写协作、包限本人或管理员。员工新公开要求两项分享权限，任缺一项仍可撤回且不得再开。保留只读消费、编辑器和旧授权替换接口。定向授权入口由 #1320 处理，不改变服务器或智能体对话框。
- 选用 Error handling。原生按标识和返回授权、脚本包按名称和布尔状态确认结果。拒绝、网络或回执错误有提示，重读显示实际结果，包括已提交但回执异常的情况。复查进行中重复操作、旧会话和读取失败。用 `make verify-ui` 内含的 `make verify-ui-ocu` 隔离栈实测并交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Resource limits、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 38. [webui] 从中心管理定向授权

- [x] 38.1 把管理员访问控件及对应测试迁入中心，旧入口复用同一逻辑。原生可授权读写，上传仅授读，显式授权与开关保持同步。用 `make verify-ui-ocu` 验证。管理员定向增删、失败回退和员工无授权控件；另以受控响应模拟个人不可读但管理全列表可见，确认能管理且无个人下载入口。实际关闭读取绕过的权限证明由后端用例承担。

归属：管理员访问控制

前置：9,28,31,37

规格：`webui-skill-center`、`ocu-uploaded-skills`、`ocu-uploaded-skill-ui`

现状：授权入口分散在原生编辑器与旧管理员页签。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 管理员管理视图与访问编辑必须能走通不扩大个人读取的同一流程。

**#1320 验证范围**（任务 38.1）

- 选用 API、Schema、Legacy compatibility。管理员从中心按类别与键读取并增撤用户和组授权。原生详情与 `access/update` 支持读写，脚本包 `GET /admin` 和 `POST /{name}/access` 仅授读。显式替换后重读，与发布开关同步；开关仍仅传发布意图。复用旧入口的访问控件和验证，保留原生编辑器保存语义，不提前撤除旧设置。
- 选用 Auth、Resource limits。员工含所有者和写协作者无定向授权入口，不读取管理员清单。OCU 关闭不请求包接口。仅管理可见包能经独立管理列表改授权，不混入个人分页、计数、下载或添加。管理清单不按卡片重复请求。浏览器受控响应模拟可见性差异，另跑 `make test-backend` 核对真实读取绕过开关关闭时的列表、添加、下载和授权边界。
- 选用 Shared state、Error handling。同键不串写，取消不提交，重复提交、旧会话和迟到读取不能覆盖新选择。拒绝、失败或回执不符均提示并以存储状态恢复，不能把读取失败当空授权。用 `make verify-ui` 含 `make verify-ui-ocu` 隔离栈验证，交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 39. [webui] 在中心上传和替换脚本包

- [x] 39.1 把 ZIP 上传控件与配对测试迁到中心，旧入口复用该控件，说明新包私有、未审核代码、撤权需重建以及同代替换时效。用 `make verify-ui-ocu` 验证。无管理权者看不到入口；首传私有、同名替换保留设置、非本人冲突、无效和超限错误、无需刷新和列表计数均有验证。

归属：上传交互

前置：24,31,33,37

规格：`ocu-uploaded-skill-ui`、`ocu-uploaded-skills`

现状：上传只在旧管理员页签，提示仍按旧的默认公开方式。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 首传和替换由同一 ZIP 名称决定，不能拆成不同权限入口。

**#1321 验证范围**（任务 39.1）

- 选用 API、Auth、File IO、Schema。OCU 开启且为管理员或有管理权限的员工才可从中心上传，关闭或无权限时无入口。用实际 ZIP 原始字节 POST `/api/v1/ocu/skills/upload`。首传私有，按包内英文名同名替换，不改变所有者、显示名、发布和具名授权、个人选择。保留现有服务器校验和创建标识契约。
- 选用 Shared state、Resource limits、Error handling。上传成功后无需重载即可看到存储结果，核对首传计数增加、替换不重复计数。失败不误报成功，显示服务端拒绝原因，非本人冲突 409、无效包 400、超过 50 MiB 的 413 后数据不变且可重试。检查重复提交、会话切换和网络失败。
- 选用 Legacy compatibility、Documentation。旧管理员设置复用同一控件与提示，保留授权和其他操作。说明新包私有、脚本未经审核、个人新增需新沙箱、撤权或删除需重建、同代替换约 60–420 秒可到已挂载沙箱，删除重建与旧挂载隔离。用 `make verify-ui` 含 `make verify-ui-ocu` 隔离栈和单测验证，交付桌面截图，无意外控制台或页面错误；不声称真实挂载时效已测。
- 同步验证矩阵及决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 Config、Release，部署和依赖不变。

## 40. [webui] 在中心编辑脚本包显示名

- [x] 40.1 迁移原显示名控件及对应测试，旧入口复用该控件。管理者可保存与清空。刷新可读名称缓存并保留英文副标题。用 `make verify-ui-ocu` 验证。中文名、清空回退、非法值保留、未授权只读和工具行历史标签有验证。

归属：脚本包标签界面

前置：15,31

规格：`ocu-uploaded-skill-ui`

现状：显示名只可在旧管理员页签维护。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 同一显示名编辑流程包含保存、清空和拒绝恢复。

**#1322 验证范围**（任务 40.1）

- 选用 Auth、API、Schema。管理员和有管理权的所有者可为脚本包编辑显示名。员工无管理权或只有读取权时不能修改，OCU 关闭时不请求包接口。沿用 `POST /api/v1/ocu/skills/{name}/display-name`，核对英文键、管理员完整回执和员工精简回执。原名、字节、授权、个人选择和同键说明型不变。
- 选用 Resource limits、Error handling。读出存储标签，中文保存、去首尾空白、32 字边界、清空回退英文名仅一次。33 字被拒时保留原输入、服务端原因和原存储值，可修正重试。网络或错误回执不误报成功。使用原有后端校验。
- 选用 Shared state、Legacy compatibility。中心和旧设置复用控件与配对测试。成功后同步可读清单的名称缓存，不把仅管理可见的包混入。验证有显示名时卡片保留英文副标题，历史工具行展开及折叠使用当前可读标签，未添加或已关闭仍可显示。旧会话、重复操作和迟到读取不能覆盖新结果。保留斜杠和历史消息现有语义。
- 选用 Documentation。用 `make verify-ui` 含 `make verify-ui-ocu` 隔离栈和单测核对，交付桌面截图，无意外控制台或页面错误。更新验证矩阵和决策记录。运行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改 ZIP、依赖或部署配置。

## 41. [webui] 在中心确认删除技能

- [x] 41.1 复用技能卡片确认流程，迁移旧包删除控件及对应测试，旧入口复用该控件。警示名称保留和旧挂载时效，正确区分种类、键与管理权。用 `make verify-ui-ocu` 验证。取消不发请求，成功更新计数与分页，失败保留条目，删除不影响同键另一类技能。

归属：卡片删除

前置：6,8,28,31,32,33

规格：`webui-skill-center`、`ocu-uploaded-skill-ui`、`ocu-uploaded-skills`

现状：原生确认与旧脚本包删除入口分离。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 确认与删除必须绑定同一卡片身份，不能只替换提示。

**#1323 验证范围**（任务 41.1）

- 选用 API、Schema、Auth、File IO。说明型按原生键和既有写权限，脚本包按英文名和所有者管理权或管理员身份，各自使用现有删除接口。仅管理可见包不授个人读取，OCU 关闭时无包操作。确认明确类别和对象，包提示英文名称保留、运行中旧挂载需重建才失效。保留后端事务和名称保留规则。
- 选用 Shared state、Error handling。取消、未授权、失效会话不发删除，Shift 不绕过确认，确认仅一次。成功重读正确清单并同步个人总数、名称缓存和末页回退。同键另一类不变。拒绝提示且保留条目，网络失败或异常回执不误报成功，按实际存储刷新，不盲目重发删除。
- 选用 Legacy compatibility。中心和旧管理员设置复用确认控件，保留管理清单和原生行为。用前端单测与 `make verify-ui` 内含的 `make verify-ui-ocu` 隔离栈核对取消、确认、失败、同键保护及分页计数，交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 Resource limits、Config、Release，不改变资源上限、依赖或部署配置。

## 42. [webui] 在卡片管理脚本包个人开关

- [x] 42.1 把个人开关及配对测试迁到中心复用，旧入口复用同一控件，按 `disabled` 展示主动关闭，区分未添加与关闭，不用 `enabled` 推断个人选择。用 `make verify-ui-ocu` 验证。包含无管理权的读者，操作防重复、失败复原、重新登录保持，移除再添加仍关闭，打开不隐式添加，原生无个人禁用控件。

归属：个人开关界面

前置：10,31,34

规格：`ocu-uploaded-skill-ui`、`ocu-uploaded-skill-preferences`

现状：只能在个人设置里关掉脚本包。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 关闭偏好和最终可用状态须在同一开关交互中区分。

**#1324 验证范围**（任务 42.1）

- 选用 API、Schema、Auth。可读脚本包以 `disabled` 的反值显示个人开关，按英文键向 `POST /api/v1/ocu/skills/{name}/toggle` 发送布尔 `enabled`，轻量响应仅表明实际可用，依据中心回读确认个人偏好。不改后端或隐式添加。无管理权的读者也能使用。说明型、仅管理可见项无此开关。OCU 关闭无包入口或请求。
- 选用 Shared state、Error handling。验证未添加时打开仍需添加，关闭后移除、再添加、重新登录仍关闭，手动打开才恢复可用，其他用户和同键说明型不变。重复点击或键盘操作只写一次，失败提示并复原，迟到响应或旧会话不能覆盖新状态。
- 选用 Resource limits、Legacy compatibility。旧个人设置与卡片复用开关和验证；旧清单不能遗漏后续页或只列可用包，保留中英文标签。下一次打开斜杠菜单反映最新可用性，历史工具行仍按可读名称。以 `make verify-ui` 含 `make verify-ui-ocu` 隔离栈和单测核对，交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 43. [webui] 按可用集合展示原生功能菜单

- [x] 43.1 分离个人可用列表和可读缓存，功能菜单与搜索从完整可用集合读取。保留已绑定技能的独立后端注入。用 `make verify-ui`（桌面浏览器）验证。仅当前可用项可手选，第二页可查，失权或移除后同会话刷新，搜索迟到不能覆盖新结果，绑定不被改写。

归属：聊天功能菜单

前置：12,34

规格：`webui-skill-center`

现状：功能菜单直接从可读缓存列原生技能。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 搜索和默认列表属于同一个手选入口。

**#1325 验证范围**（任务 43.1）

- 选用 API、Auth、Schema、Resource limits。功能菜单和搜索只从 `GET /api/v1/skill-center/` 的 `kind=native&usable=true` 完整集合取值。验证本人、默认可用及已添加项能选，未添加、停用、失权、同键包不混入。超过 30 条时能找到并选择第二页技能。核对空结果、标识与分页完整性，不能展示残缺清单。
- 选用 Shared state、Error handling。个人可用列表与可读缓存分开。同页添加、移除和失权后再打开或搜索只见当前可用项。迟到查询和旧会话不能覆盖最新结果，读取失败不沿用过期可选项，恢复后可重试。过滤或未完成的读取不能丢掉其他有效选择。
- 选用 Legacy compatibility。保留工具菜单、原生技能管理及可读缓存调用方，菜单操作不改存储的智能体绑定和后端独立注入。只改功能菜单手选路径，美元符号、斜杠入口和输入按钮、草稿、默认预选由 #1326、#1327、#1330 验证。用前端单测和 `make verify-ui` 桌面验证请求、选择和同页刷新，交付截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 44. [webui] 按可用集合筛选美元符号提及

- [x] 44.1 原生 $ 入口只检索可用项，复用中心查询，保持选择后标记与键盘行为。用 `make verify-ui`（桌面浏览器）验证。未添加和停用不可选，添加后可选，移除后消失，后续页可查，已有标记与显示名不变。

归属：原生提及

前置：12,34

规格：`webui-skill-center`

现状：$ 提及直接检索所有可读项。

Suggested fixture level: expanded - 工作空间权限、状态或旧交互兼容

Minimal mergeable slice: atomic: 仅覆盖一个提及入口及其搜索结果。

**#1326 验证范围**（任务 44.1）

- 选用 API、Auth、Schema、Resource limits。美元符号入口及搜索复用中心 `kind=native&usable=true` 完整分页查询。未添加且无默认资格、停用、失权和脚本包均不可选。添加后可选，移除后再次搜索消失。验证第二页可查、空查询、无结果和分页读取失败。
- 选用 Shared state、Error handling。输入新词、关闭、切换会话及个人选择写入期间不得选中旧结果，迟到响应无效。失败不沿用旧列表，恢复后可再查。核对键盘上下、确认、鼠标选择和清空后的选中位置。
- 选用 Legacy compatibility。保留 `CommandSuggestionList` 的 `type=skill`、原生标识及名称、提示转义与既有提及标记。核对历史显示名不被改写。斜杠入口留给 #1327，不改后端。运行配对单测和 `make verify-ui` 桌面浏览器，交付截图，无意外控制台和页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 45. [webui] 让斜杠菜单区分两类可用项

- [x] 45.1 同步 / 中的原生、工作区脚本包两组及键盘索引。个人状态变化后更新，工具行仍查全量可读元数据。用 `make verify-ui-ocu`（隔离浏览器栈）验证。同名跨类选择序列化正确，关闭或未添加不可选，历史标签保留。关闭 OCU 无脚本包请求，原生和提示词分组照常工作。

归属：斜杠菜单

前置：10,12,34,42

规格：`webui-skill-center`、`ocu-uploaded-skill-ui`、`ocu-uploaded-skill-preferences`

现状：斜杠菜单的原生分组可跳过添加规则。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 共享键盘索引和选择回调必须与可见的各组严格一致。

**#1327 验证范围**（任务 45.1）

- 选用 API、Auth、Schema、Resource limits。原生组复用 `kind=native&usable=true` 完整分页与搜索。包组读个人轻量可读清单，只提供 `enabled` 项。无默认资格且未添加、已停用、个人关闭或失权时不提供手选。OCU 关闭后无包请求和分组，原生、提示词和普通命令仍可用。
- 选用 Shared state、Error handling。最新查询和会话决定可见项，个人改动在同页刷新。检查空列表、迟到结果、请求失败、过滤和跨组键盘上下选择，索引与实际显示顺序一致，不能选中失效项或混淆同名种类。
- 选用 Legacy compatibility。按显示名排序，保留中英文查询、已有命令与提示词，核对点击及键盘插入。原生使用原有标识、名称与手选回调，脚本包发出 `<$ocu--{name}|{shown name}>`，不产生原生手选。全量可读名称仍供历史工具行使用，关闭或未添加不丢标签。不改后端绑定与工具执行。用单测及 `make verify-ui` 内含 `make verify-ui-ocu` 隔离栈验证，交付桌面截图，无意外控制台或页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 46. [webui] 给受控 OCU 提示提供按用户区分的技能清单

- [x] 46.1 在已有 `/system-prompt` 桩中按隔离测试用户和场景提供有标记、无标记、错路径、空等清单，提供本轮 fixture 配置方式。用 `make test-ocu-stub-public` 验证。两个用户同聊天取件仍隔离，真实清单格式可用；默认响应、视频特性、未知功能和无清单行为不变，不外泄身份、凭据或内部地址。

归属：浏览器测试提示桩

前置：19

规格：`ocu-skill-mention`、`ocu-skill-registry-api`

现状：桩只返回功能文字，忽略请求的用户和聊天上下文。

Suggested fixture level: expanded - 跨用户测试输入与旧桩协议兼容

Minimal mergeable slice: atomic: 提示入口和同次请求的清单构造必须共同生效，否则测试无法指定用户。

**#1328 验证范围**（任务 46.1）

- 选用 API、Config、File IO、Shared state。只扩展已有测试桩和本轮隔离测试配置，说明如何选择用户及场景。按请求中的测试用户与聊天区分，同一聊天两名用户请求不得串用。缺省或未命中仍无清单。配置在隔离栈内生效，不进入生产、不复用旧轮次。
- 选用 Auth、Schema、Resource limits。仅受控样本，匹配固定 OCU 的 XML 根、紧随的转义标记、合法名称与 `/mnt/skills/user/{name}/SKILL.md`。验证带标记、无标记、错误路径、空及无清单。公开响应和新证据不泄露身份、凭据或内部地址，不增加公开配置入口，保留原私有观测契约。
- 选用 Error handling、Legacy compatibility。异常配置不得误命中；保留默认、空特性、video、未知功能 400、纯文本与公开前缀。用 `make test-ocu-stub-public` 验证实际请求和用户隔离，不改生产 filter 或模型回显，不宣称沙箱实际挂载。
- 选用 Documentation。说明测试场景与验证边界，执行 `make doc-gate`、`make decisions-verify`、`make lint-scoped` 及修改文件的格式检查。测试设施无产品发布与依赖变化，不选 Release。

## 47. [webui] 让测试模型区分实际收到的技能来源和次数

- [x] 47.1 为已有模型桩增加限定测试样本的接收投影，分别记录原生正文、原生清单、脚本包手选与绑定的名称和次数。用 `make test-ocu-stub-public` 验证。输入已知混合样本可核对来源、去重和缺席；聊天原文、用户消息伪造的指令、凭据和系统提示全文不得进入证据。默认回复与原有图像、视频和原生场景兼容。

归属：浏览器桩模型观测

前置：无

规格：`ocu-skill-mention`、`webui-skill-center`

现状：测试模型只回显功能和原生正文名称，无法识别原生清单或脚本包指令。

Suggested fixture level: expanded - 模型边界证据格式与输出隔离

Minimal mergeable slice: atomic: 同一接收投影须区分各类来源，才能证明手选、绑定和清单没有互相冒充。

**#1329 验证范围**（任务 47.1）

- 选用 API、Schema、Shared state。沿用模型桩实际接收的系统消息，限定测试样本，按原生正文、原生清单、脚本包手选、包绑定四类分别核对名称和出现次数。验证混合、重复、同键、缺席和多个请求不串用。保留实际次数，让重复注入可被发现。格式与 WebUI 中间件和固定 OCU 过滤器相符。
- 选用 Auth、Resource limits、Error handling。输出仅限已知测试名和计数、既有受控回显。用户消息伪造指令、聊天原文、凭据、系统提示全文和任意未知名不得进入证据。错误或不完整片段不充当完整样本。限定输出，不持久化请求或开新观测接口。
- 选用 Legacy compatibility、Documentation。用 `make test-ocu-stub-public` 对实际模型 HTTP 流式、非流式与旧默认、视频、图像、原生样例回归。记录浏览器如何判别来源和零次，不改生产模型或推断真实挂载。执行 `make lint-scoped`、`make doc-gate`、`make decisions-verify` 和修改文件格式检查。
- 不选 Config、File IO、Release。只在已有隔离测试范围内识别样本，不新增部署配置、文件写入、依赖或发布步骤。

## 48. [webui] 保持草稿与默认技能选择一致

- [x] 48.1 让输入按钮、默认预选、已选列表与恢复草稿使用个人可用状态。用 `make verify-ui-ocu` 验证。原生技能移除或停用后新发送不带旧手选 ID；后端未添加但可读、启用的绑定仍能在受控模型接收投影中识别，旧消息中的提及保持正常，不反向添加。

归属：聊天选择状态

前置：16,43,44,45,46,47

规格：`webui-skill-center`

现状：聊天默认值、恢复草稿、选择弹窗和按钮还使用全量可读缓存。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 同一选择跨默认值、草稿和发送传递，漏一处会恢复旧手选。

**#1330 验证范围**（任务 48.1）

- 选用 API、Auth、Schema、Resource limits。核对 `Chat.svelte`、`MessageInput.svelte`、`SkillsModal.svelte`、功能菜单、默认值和草稿到请求的手选路径，复用完整分页可用集合，保留第二页有效选择。验证无可用项、未添加、移除、失权和全局停用不带旧手选 ID，个人可用时仍可发送。检查按钮、计数及弹窗一致。
- 选用 Shared state、Error handling。写入后同会话刷新，发送前防止未完成读取、旧会话或迟到的默认值恢复旧手选。覆盖恢复草稿、切换或重开、失败恢复和快速发送，错误时不发未经确认的手选。保留其他工具、过滤器、消息和原有发送生命周期。
- 选用 Legacy compatibility。以真实员工和可读启用但未添加的原生绑定验证：检查浏览器发送的 `skill_ids` 与模型接收投影，后端仍按绑定注入，存储绑定与个人添加不变。历史提及保留。无需改生产后端。用 `make verify-ui` 含 `make verify-ui-ocu` 受控模型验证，交付桌面截图，无意外控制台和页面错误。
- 选用 Documentation。更新验证矩阵和决策记录。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Config、Release，不改变文件读写、资源上限、依赖或部署配置。

## 49. [webui] 将管理员旧页签操作的浏览器验收切到中心

- [x] 49.1 将管理员旧操作流程的浏览器断言改走中心，复用新入口覆盖并保留独立旧入口存在性对照直至撤除。用 `make verify-ui-ocu` 验证。上传错误原因、授权重开、删除确认、显示名和时效提示均在中心有实测，旧页签仍能进入，截图和清理有效。

归属：管理员浏览器用例

前置：38,39,40,41

规格：`ocu-uploaded-skill-ui`

现状：上传、访问、显示名和删除的联合用例通过旧管理员页签进入。

Suggested fixture level: compact - 仅迁移现有浏览器操作场景

Minimal mergeable slice: atomic: 同一管理链的上传、维护与清理必须指向同一个可用入口。

**#1331 验证范围**（任务 49.1）

- 选用 API、Auth。管理员从 `/workspace/skills` 的卡片或管理清单上传真实 ZIP，核对私有授权、说明、无重载及总数变化。重开定向授权显示原组和私有状态，关闭不产生写入。保留员工、管理可见但个人不可读、同名两类技能和替换的对照，复用现有中心用例。
- 选用 Shared state、Error handling。错误文件展示后端 400 原因且原包仍在。显示名保存后重读，33 字拒绝保留输入且存储不变。保留保存期间关闭重开、延迟授权写与卡片或管理清单读取重叠的顺序及写入次数。撤销删除零请求，确认只删一次，核对列表和总数恢复。脚本包与测试组在失败时也要清理。
- 选用 Legacy compatibility。核对 `ocu-skills`、`ocu-skill-display-name`、`ocu-skill-choices` 及 `ocu-skill-fixtures` 的管理员操作路径。旧管理员深链接和搜索只做独立可达性对照，保留个人页签、工作区关闭时隐藏且无请求、斜杠菜单及历史用例。撤除入口留给 51.1。
- 选用 Documentation。同步验证矩阵。执行 `make verify-ui-ocu`（可按 CI 分片），核对撤权和替换两类时效提示、桌面截图及无意外控制台或页面错误，不推断真实沙箱的生效时间。执行改动格式检查、`make lint-scoped`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 Config、File IO、Schema、Resource limits、Release，沿用已有 ZIP、接口和隔离环境，不改生产代码、格式、限制或部署。

## 50. [webui] 将个人旧页签操作的浏览器验收切到中心

- [x] 50.1 把个人开关、标签与重开的浏览器断言切到中心，保留旧页签尚可进入的独立对照。用 `make verify-ui-ocu` 验证。键盘与鼠标重复操作只提交一次，刷新和重新登录读回有效状态，斜杠菜单及工具标签仍覆盖，保存截图且清理成功。

归属：个人偏好浏览器用例

前置：40,42,45

规格：`ocu-uploaded-skill-ui`、`ocu-uploaded-skill-preferences`

现状：个人开关和显示名的浏览器断言仍通过旧个人页签进入。

Suggested fixture level: compact - 仅切换已有个人流程的验收入口

Minimal mergeable slice: atomic: 开关持久性与再次打开的检查不能跨两个入口各验一半。

**#1332 验证范围**（任务 50.1）

- 选用 API、Shared state。把 `ocu-skills.e2e.ts` 的个人开关操作移到 `/workspace/skills` 的脚本包卡片。本人拥有的私有包默认开启，说明可见。以键盘和鼠标操作并在写入期间重复触发，核对每次切换只有一条 POST、布尔值、成功应答和刷新后实际读回值。保留重新打开时的状态核对。
- 选用 Auth、Error handling。复用 `ocu-skill-preference.e2e.ts` 对员工拒绝回退、添加和个人禁用相互独立、重新登录、所有者状态不变及同页斜杠菜单的验证。保留删除后测试数据清理和失败分支清理。
- 选用 Legacy compatibility。将 `ocu-skill-display-name.e2e.ts` 的主显示名和次英文名验收迁到中心，保留无显示名、斜杠标记、草稿及历史工具标签对照。旧个人页签深链接和搜索独立可达，保留管理员对照及工作区关闭时隐藏且无脚本包请求。撤除个人入口留给 52.1。
- 选用 Documentation。更新验证矩阵。用 `make verify-ui-ocu`（允许 CI 分片）核对桌面截图和控制台、页面错误，仅允许明确预期的拒绝。执行改动格式检查、`make lint-scoped`、`make anti-drift`、`make doc-gate` 和 `make decisions-verify`。不选 Config、File IO、Schema、Resource limits、Release，沿用原夹具和接口，无生产、格式、限制或部署变化。

## 51. [webui] 撤除旧管理员设置页签

- [x] 51.1 在管理控件和断言均迁移后，移除旧管理员页签注册、渲染、搜索词与专属薄容器。同步将该入口存在性测试改为消失断言。用 `make verify-ui-ocu` 验证。两种 OCU 状态下旧管理员深链接和搜索不发起管理请求，中心管理员路径可用，此时个人页签仍在；保留其独立深链接与搜索测试。

归属：管理员设置

前置：32,36,49,50

规格：`ocu-uploaded-skill-ui`

现状：管理员设置仍有旧入口，原操作和控件已有中心承接。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 注册与深链接渲染同时移除才能避免保留失效入口。

**#1333 验证范围**（任务 51.1）

- 选用 API、Config、Auth。工作区开和关时分别打开管理员设置、搜索、访问旧管理员深链接。核对设置已挂载且其他管理页签能用，无旧管理页签和内容、无旧入口触发的管理请求。开启时搜索和独立个人深链接仍能到达个人页签，关闭时两个入口都隐藏且无脚本包请求。保留角色边界，中心管理链仍由 49.1 验证。
- 选用 Shared state、Error handling、Legacy compatibility。移除注册、分类、图标、渲染、过滤特例、`OcuSkills` 专属容器和不再使用的参数与分支。逐项核对其测试，中心仍适用的上传、授权、显示名、删除、写入中重开、拒绝及迟到应答由共用控件或真实流程验证，有缺口则迁移。保留个人偏好及工作区关闭的对照。1365 行上限不变，退出条件留给 52.1。
- 选用 Documentation。更新验证矩阵和本次决策。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、改动格式检查和 `make verify-ui`（含 OCU，可按 CI 分片）。交付桌面截图，无意外控制台和页面错误。不选 File IO、Schema、Resource limits、Release，无新文件操作、存储、接口格式、资源限制或部署变化。

## 52. [webui] 撤除旧个人设置页签并更新退出条件

- [x] 52.1 移除旧个人设置注册、搜索、渲染和剩余专属薄容器，同步最后的旧入口断言。按 Ledger 27 改写 `SettingsModal.svelte` 例外理由及 WP10 退出条件，1365 上限不升。用 `make verify-ui-ocu` 验证。旧搜索、两个深链接在开关两态均无旧内容和仅由旧入口触发的请求，其他设置与新中心可用。

归属：个人设置与行数约束

前置：50,51

规格：`ocu-uploaded-skill-ui`

现状：最后一个工作区 Skills 页签及旧深链接仍存在，删除将触发原行数例外退出条件。

Suggested fixture level: expanded - 旧入口退出与已批准的项目约束

Minimal mergeable slice: atomic: 最后一个页签移除即触发原退出条件，须在同一提交保留已批准的 WP10 余量。

**#1334 验证范围**（任务 52.1）

- 选用 API、Auth、Legacy compatibility。分别在工作区开和关时，从旧个人及管理员深链接和设置搜索验证两个入口、内容及其专用请求均消失。检查正常设置仍可操作。监测 `/api/v1/ocu/skills` 以及旧个人页签的 `kind=uploaded` 清单，区别于正常初始化。保留个人角色边界及中心开关、重新登录、管理、斜杠菜单与历史标签对照。
- 选用 Shared state、Error handling。删除个人注册、搜索、渲染、专属容器和仅此入口所用的读取，核对原组件与 API 测试去向。保留共用分页校验、失败回退、身份变化和写入去重，清理失效引用和仅属于旧页签的翻译，保留聊天分组译名。
- 选用 Config、Documentation。核对 `constraints.yaml` 对 `SettingsModal.svelte` 仍为 1365，理由和退出条件符合 Ledger 27，核对文件实际行数。同步决策、用户入口和验证矩阵，含总数刷新说明。执行严格规格校验、格式、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、`make verify-ui`（含 OCU，可按 CI 分片），核对桌面截图与无意外控制台和页面错误。不选 File IO、Schema、Resource limits、Release，无新存储或文件读写、接口格式、资源限制或依赖变更。

## 53. [webui] 让智能体编辑器列出所有可读的原生技能

- [x] 53.1 让智能体作者按可读集合跨页选择原生技能，停用项标明不可运行，保留已有无权项的键且允许解除。沿用大模型设置中原有行为。用 `make verify-ui-ocu`（隔离浏览器栈）验证。未添加、全局停用和第二页可读项均可绑定并保留，停用有明确标示，模型设置控件保持原行为。

归属：原生绑定选择

前置：12,16

规格：`webui-agent-uploaded-skill-bindings`、`webui-skill-center`

现状：现有原生选择器按全局启用过滤。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 原生技能选择器须分别识别智能体与大模型两种调用模式，避免改变后者。

**#1335 验证范围**（任务 53.1）

- 选用 API、Auth、Resource limits。真实作者通过智能体创建和编辑入口选择原生技能。验证 30 条边界之外的可读项、未添加及全局停用项均能找到并选中，停用状态在选择和重开后明确标示不可运行。禁用工作区不应移除原生能力。失权或缺失只回显存量键，不显示私有详情。
- 选用 Schema、Shared state、Error handling。对照保存请求、存储和重开后的 `meta.skillIds`。无权键可单独解除，未解除时保留，移除最后一项清空绑定。验证空列表、部分页失败、重试、过期响应或会话切换不串数据，不静默清空。保留无关元数据、授权和个人状态，不新增添加或启用请求。
- 选用 Legacy compatibility、Documentation。大模型设置保留原有读取、过滤停用、选择及保存；原生手选继续只取个人可用项。保留原工具、知识、过滤器及两种编辑文案的浏览器对照。同步验证矩阵、决策和涉及的翻译。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、改动格式检查和 `make verify-ui`（含 OCU，可按 CI 分片）。交付桌面截图，核对清理和无意外控制台或页面错误。不选 Config、File IO、Release，不改依赖、存储或部署配置。

## 54. [webui] 在智能体编辑器绑定可读脚本包

- [x] 54.1 让创建与编辑模式的 AgentBindings 选择所有可读脚本包，按英文名有序去重并写入 meta.ocuSkills，清空时移除。保持原生与大模型设置分离。首版即保留所有已存但未明确取消的键，检索失败不得丢失。用 `make verify-ui-ocu`（隔离浏览器栈）验证。私有智能体可绑定未添加或个人关闭的包，翻页搜索、保存、重开、同键跨类及清空不改其他元数据和个人状态。大模型设置不显示此项。工作区关闭不发上传请求且保存不清空旧键。

归属：智能体绑定

前置：12

规格：`webui-agent-uploaded-skill-bindings`

现状：编辑器只保存原生 skillIds。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 选择控件必须与序列化、回显一起交付，否则保存会丢值。

**#1336 验证范围**（任务 54.1）

- 选用 API、Auth、Resource limits。智能体创建和编辑均可从可读集合搜索并选择本人私有、未添加、个人关闭以及第 30 条之后的脚本包。核对显示名和英文名同显与检索，不取管理清单、不可读详情或 ZIP，不发添加或启用写入。
- 选用 Schema、Legacy compatibility。对照真实创建、更新、存储及重开的 `meta.ocuSkills`，数组仅保留非空字符串，按首次出现顺序去重。改显示名后仍按英文名回显。原生 ID 和脚本包英文名相同时各自独立，解除最后一项只清空相应字段。无关编辑保留其他绑定、元数据及授权。大模型设置保留原有控件，不发脚本包请求。
- 选用 Shared state、Error handling。已选项独立于筛选、分页、空清单与读取状态。失败或缺页保留已有键，能重试，旧会话及迟到应答不能覆盖新结果。关闭工作区时无脚本包控件和请求，保存其他字段仍保留原绑定。不得暴露未授权的显示名。
- 选用 Documentation。更新决策、验证矩阵和相关翻译。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、格式及 `make verify-ui`（含 OCU，可按 CI 分片）。交付桌面截图，核对清理和无意外控制台或页面错误。不选 Config、File IO、Release，沿用现有功能开关与脚本包夹具，不改文件读写、依赖或部署。

## 55. [webui] 保护不可用的存量绑定

- [x] 55.1 将缺失或失权统一标为不可用，与未添加、已关闭、暂时加载失败分开标示。保留未解除键，提供解除操作，不泄漏陌生记录，处理旧的无效数组。用 `make verify-ui-ocu`（隔离浏览器栈）验证。被删除或失权仅按存量键提示，可解除。筛选、失败和关闭 OCU 不抹除绑定，关闭时零包请求。保留无效依赖再公开仍触发 WP2 拒绝。

归属：绑定兼容

前置：54

规格：`webui-agent-uploaded-skill-bindings`

现状：存量键不一定在可见目录或当前页。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 存量回显与保存需要同一套保留规则才能避免丢数据。

**#1337 验证范围**（任务 55.1）

- 选用 API、Auth、Error handling。真实私有智能体保留已删除包和编辑者失权包，二者都只按键提示不可用，不取或显示私有详情。验证私有保存、重开、逐项解除；保留失效依赖时再发布，真实 400 含 `agent_publish_blocked`、`uploaded_skill` 及对应英文名，拒绝后存储和授权不变。
- 选用 Schema、Legacy compatibility。存量数组中的重复、空字符串和非字符串不产生多余绑定，有效键按首次出现顺序保留；非数组不报错且不产生选择。保留同键原生绑定、其他元数据、大模型设置和已有个人状态。
- 选用 Shared state、Resource limits。可读未添加、个人关闭、可用、不可用和暂时加载失败的提示能区分。检查默认可用项、后页、搜索、读取失败与重试，旧应答不恢复私有详情。工作区关闭时零包请求、无包选择控件，其他编辑不清空绑定。复用 54.1 已有浏览器对照。
- 选用 Documentation。同步验证矩阵、决策及相关翻译。执行格式检查、`make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify` 和 `make verify-ui`（含 OCU，可按 CI 分片）。交付桌面截图，无意外控制台或页面错误，清理测试数据。不选 Config、File IO、Release，沿用现有配置、测试 ZIP 和发布接口，不改存储、依赖或部署。

## 56. [webui] 一并发布原生技能时只提交发布意图

- [x] 56.1 让卡片和编辑器共用的原生依赖发布步骤只发送 `{published:true}`，校验本人、管理和两项分享资格，读取返回的实际授权再决定是否重试。用 `make test-frontend` 验证。已撤销的组或新加的个人授权不被旧快照写回，拒绝和无通配成功响应都停在提示中，知识库原有流程不变。

归属：原生依赖发布

前置：4

规格：`webui-agent-publish-controls`、`webui-skill-center`

现状：一并发布原生技能会先读再提交旧授权数组。

Suggested fixture level: expanded - 智能体发布与资源授权并发更新

Minimal mergeable slice: atomic: 同一发布步骤必须既发正确意图又验证结果，才能安全地重试智能体请求。

**#1338 验证范围**（任务 56.1）

- 选用 Auth、Shared state。原生技能只允许本人、`unpublished`、具备 `workspace.skills`、`sharing.skills` 和 `sharing.public_skills` 时一并发布。管理员也必须是所有者。对照他人、缺失、各权限缺一、弹窗打开或等待期间资格变化。未选项无写入。
- 选用 API、Schema。验证共用流程发往对应 ID 的 `access/update` 仅有 `{published:true}`，不读旧技能详情或提交授权数组。弹窗打开后撤销的组不恢复、新增的个人或组授权不丢失。仅匹配 ID 且存在用户通配读的有效回执才算成功。
- 选用 Error handling、Legacy compatibility。拒绝、空或格式错误的回执、错误 ID、缺通配读或仅通配写均在弹窗指出失败项，不显示服务端原文、不继续或重试。保留已完成步骤；关闭后不再推进，全部成功仅重试一次。对照知识库原流程、创建与编辑和卡片入口，脚本包保持不可选。
- 选用 Documentation。同步验证说明和决策。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、改动格式检查和 `make verify-ui`（可按 CI 分片），核对截图及无意外控制台或页面错误。不选 Config、File IO、Resource limits、Release，沿用现有接口、配置和发布范围。

## 57. [webui] 让被拒的智能体一并发布本人的包

- [x] 57.1 在卡片和创建、编辑共用的对话框接入 uploaded_skill。按类别与键选择和命名，核实当前管理和分享权限、OCU 功能开关、归属和返回结果。用 `make test-frontend`（组件用例）验证。同键只发布所选类别；他人、缺失、无权限或关闭 OCU 不可选。部分失败保留已完成项并指明失败项；中途关闭不再继续；全部成功只重试一次。

归属：发布对话框

前置：14,54,56

规格：`webui-agent-publish-controls`、`ocu-uploaded-skills`

现状：WP2 对话框仅允许本人知识库和原生技能。

Suggested fixture level: expanded - 发布权限与多步失败状态

Minimal mergeable slice: atomic: 选择资格、逐项发布与重试是同一对话框状态机，必须同时支持两个调用方。

**#1339 验证范围**（任务 57.1）

- 选用 Config、Auth、Legacy compatibility。工作区开启且本人拥有未公开包时，管理员或具备管理和两项分享权限的员工可选择。逐一验证他人、缺失、权限缺一、工作区关闭、成员与大模型仅列出而不能选，无额外详情和发布请求。保留知识库与原生技能规则。
- 选用 API、Schema、Shared state。组件走真实客户端，确认同键不同类只写所选的 `uploaded_skill`，向对应英文名的 `/publish` 仅发送 `{published:true}`。核对同名和严格布尔真回执、重复点击、执行期间开关或资格变化、全部成功只重试一次，再被拒绝时按新清单重选。
- 选用 Error handling、Documentation。中途请求拒绝、丢失回执、错名、未公开均指明失败项，不显示后端原文，已成功项保留，不继续、不重试。执行中关闭、卸载或登录失效不再发下一项。更新验证矩阵与决策。执行 `make test-frontend`、`make typecheck`、`make lint-scoped`、`make coverage-gate PART=frontend`、`make anti-drift`、`make doc-gate`、`make decisions-verify`、格式和 `make verify-ui`（可按 CI 分片），截图与控制台检查。真实三入口发布链由 58.1 验收。不选 File IO、Resource limits、Release，不变更文件、资源上限、依赖或部署。

## 58. [webui] 验证智能体编辑器和卡片的真实发布链

- [x] 58.1 用本地员工测试账号在两种发布入口经历 400、选择本人脚本包、重试和重新读取授权。用 `make verify-ui-ocu`（隔离浏览器栈）验证。创建、编辑及卡片重试后均能核对通配和具名授权；他人私有包不泄名、不可勾选，关闭 OCU 无包请求，团队依赖确认仍有效。原生一并发布只用意图，在打开对话框后增撤的具名授权不受影响。

归属：智能体发布联调

前置：24,37,53,55,57

规格：`webui-agent-publish-controls`、`webui-agent-uploaded-skill-bindings`

现状：现有浏览器场景没有上传技能的授权读回。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 同一依赖拒绝在两个入口复用，需要对照真实授权而非仅验证对话框。

**#1340 验证范围**（任务 58.1）

- 选用 API、Auth、Schema。在 `make verify-ui-ocu` 中用本地员工账号分别操作创建、编辑、卡片。先核对真实 400、`agent_publish_blocked`、依赖类别和英文键、拒绝时无创建或原记录未变，再仅选本人符合条件的包，确认发布请求、回执及原智能体请求只重试一次。独立读回每条链的脚本包通配读和具名授权、智能体公开读与原有绑定及授权。
- 选用 Shared state、Error handling、Legacy compatibility。拒绝弹窗打开后增撤原生技能定向授权，确认发布仅发 `{published:true}`，最终授权含新名单和公开读，不复活撤销项。验证他人私有包仅显示键、不可选、不获取详情；工作区关闭无包请求。保留团队依赖 409 确认与知识库对照，验证失败后清理和无意外控制台或页面错误。
- 选用 Config、Documentation。核对默认浏览器发现及定向入口，变更清单时同步 Playwright 和验收脚本及其测试。更新验证矩阵，交付桌面截图。执行 `make verify-ui`（含 OCU，可按 CI 分片）、相关入口测试、改动格式检查、`make lint-scoped`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Resource limits、Release，使用现有测试 ZIP、隔离服务和权限规则，不改生产配置或依赖。

## 59. [webui] 验证智能体绑定从保存到模型请求

- [x] 59.1 以固定生产 filter、真实智能体绑定和两名用户各自被明确控制的清单验证聊天到模型请求。用 `make verify-ui-ocu` 验证。读取模型接收投影，已添加、未添加、关闭、撤权、同名手选、换用户和普通大模型分别断言绑定和手选来源及次数。原生绑定独立，停用不注入。桩清单不作为真实挂载或清单生成证据。

归属：跨仓运行验收

前置：13,22,24,45,46,47,48,53,55

规格：`ocu-skill-mention`、`webui-agent-uploaded-skill-bindings`、`ocu-skill-registry-api`

现状：仅靠编辑器和 filter 单测无法证明实际模型收到的请求。

Suggested fixture level: expanded - 跨会话状态、权限或文件交互

Minimal mergeable slice: atomic: 从编辑器到模型接收的链条只能在两仓契约同时具备后验证。

**#1341 验证范围**（任务 59.1）

- 选用 API、Config、Schema。在 `make verify-ui-ocu` 通过真实编辑器保存并读回原生 ID 和脚本包英文名，使用既有固定提交的生产过滤器、按测试账号与聊天设置的清单及受控模型。验证已添加且清单命中的绑定一次，未添加、个人关闭、撤权且清单不含时零次。手选与同名绑定同时存在时手选一次、同名绑定零次，其他绑定不受影响。
- 选用 Auth、Shared state、Legacy compatibility。用两位不同调用者及对应清单核对同一智能体，验证切换用户无残留。普通大模型即使携带同名配置也无隐式指令，显式手选仍有效。原生绑定按读取权与全局启用独立生效，未添加仍可参与、停用不注入。核对手选请求、实际权限与状态及完整新回复，不反向添加。
- 选用 Error handling、Documentation。防止旧回复、请求失败或错误用户被计为零次成功。沿用样本标记，证据不暴露凭据、邮件或完整系统提示，清理账号、聊天、模型、测试技能和过滤器并恢复供应商设置。同步矩阵及证据边界，交付桌面截图，无意外控制台或页面错误。执行 `make test-ocu-stub-public`、相关浏览器入口测试、`make verify-ui-ocu`（可按 CI 分片）、格式、`make lint-scoped`、`make anti-drift`、`make doc-gate`、`make decisions-verify`。不选 File IO、Resource limits、Release，复用既有场景写入与受限投影，不改生产过滤器、固定版本、资源上限或部署。

## 60. [webui] 同步技能词汇和权限说明

- [x] 60.1 更新上传 skill 和技能中心术语、权限说明及对应边界文档；说明只读消费、两项发布权限、管理员管理与定向授权、旧账号和旧授权。用 `make doc-gate` 并通读词汇规格，检查两种身份、内置区别、默认启用和个人设置示例，旧说法消失，链接有效。同步权限说明、验证矩阵和关键路径证据边界，区分员工管理资格、个人可用和原生运行时管理员绕过。

归属：术语与运维

前置：4,24,32,37

规格：`agent-platform-vocabulary`、`webui-workspace-tabs`

现状：词汇和权限文档仍说仅管理员上传、技能权限控制入口。

Suggested fixture level: none - 仅修改文档与术语

Minimal mergeable slice: atomic: 同一权限术语在使用者文档与操作说明必须一致。

## 61. [webui] 重写技能中心用户流程与回滚说明

- [x] 61.1 重写用户手册与运维步骤，含两种下载、添加、关闭、旧绑定、撤权、同代替换及私有重建隔离。用 `make doc-gate` 并对照验收项通读文档。说明协调升级时暂停写入、停用旧客户端、清理无标识缓存并重建旧沙箱、成对验证后恢复；回滚保留名称及创建标识，不启用按名下载，不混合投产。不再指向旧设置页；保留离线与时效限制。

归属：使用指南

前置：21,23,25,26,33,35,36,38,39,40,41,42,52,53,58,59,60

规格：`ocu-uploaded-skill-ui`、`webui-skill-center`、`ocu-uploaded-skills`、`ocu-skill-cache-safety`、`ocu-skill-registry-api`

现状：旧操作手册指向两个设置页签并承诺默认公开。

Suggested fixture level: none - 仅修改文档与术语

Minimal mergeable slice: atomic: 同一份手册的主流程与撤销说明必须描述同一状态机。
