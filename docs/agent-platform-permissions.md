# 智能体平台的员工权限

智能体平台要求普通员工（角色为「用户」）能在「工作空间」里创建智能体、知识库和技能，并在可见性下拉框里选择「公共」。为此需要打开九项默认权限。本文说明九项权限是什么、对应的环境变量怎样到达容器、为什么这些变量在已经启动过的实例上不起作用，以及管理员要做的一次性操作和验证方法。

## 九项权限

| 权限                       | 「编辑默认权限」中的开关         | 环境变量                                                    |
| -------------------------- | -------------------------------- | ----------------------------------------------------------- |
| `workspace.models`         | 工作空间权限 →「访问模型列表」   | `USER_PERMISSIONS_WORKSPACE_MODELS_ACCESS`                  |
| `workspace.knowledge`      | 工作空间权限 →「访问知识库」     | `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ACCESS`               |
| `workspace.skills`         | 工作空间权限 →「允许访问“技能”」 | `USER_PERMISSIONS_WORKSPACE_SKILLS_ACCESS`                  |
| `sharing.models`           | 共享权限 →「分享模型」           | `USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_SHARING`           |
| `sharing.knowledge`        | 共享权限 →「分享知识库」         | `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_SHARING`        |
| `sharing.skills`           | 共享权限 →「分享“技能”」         | `USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_SHARING`           |
| `sharing.public_models`    | 共享权限 →「模型公开分享」       | `USER_PERMISSIONS_WORKSPACE_MODELS_ALLOW_PUBLIC_SHARING`    |
| `sharing.public_knowledge` | 共享权限 →「公开分享知识库」     | `USER_PERMISSIONS_WORKSPACE_KNOWLEDGE_ALLOW_PUBLIC_SHARING` |
| `sharing.public_skills`    | 共享权限 →「公开分享“技能”」     | `USER_PERMISSIONS_WORKSPACE_SKILLS_ALLOW_PUBLIC_SHARING`    |

- 开关里的「模型」就是「工作空间」里的「智能体」标签：智能体是在那里创建的自定义模型。
- 这里的「技能」是「工作空间」的「技能」标签，与管理员上传的[工作区 Skills](uploaded-skills.md) 无关。
- 可见性下拉框只有在分享和公开分享都打开时才提供「公共」，所以三类各需要三项，共九项。
- 「访问提示词」「访问工具」不打开；「访问授权」的两项（`access_grants.allow_users`、`access_grants.allow_groups`）保持代码默认值，不受影响。
- 代码中这九项的默认值都是关闭；不设置这九个变量时，新实例的九项权限全部关闭。

## 变量怎样到达容器

镜像不带这九个变量：只有用 OCU 仓库的部署脚本 `deploy/up.sh` 启动整套服务，并且所在 OCU checkout 的 overlay 文件 `deploy/production-like-test/compose.webui.override.yml` 写有这九个变量时，它们才进入 WebUI 容器。

- overlay 从 DankerMu/open-computer-use#308 起在 WebUI 服务的 `environment` 中把九个变量设为 `"true"`。用更早的 checkout，或不经 `deploy/up.sh` 启动，容器里就没有这些变量。
- 在 OCU checkout 根目录执行 `grep -c '^ *USER_PERMISSIONS_WORKSPACE_' deploy/production-like-test/compose.webui.override.yml`，结果应为 `9`。

## 变量只在实例首次启动时起作用

默认权限以一条记录（配置键 `user.permissions`）存在 WebUI 数据库中。在默认开启的持久化配置下，只要这条记录存在，WebUI 就用它，不看环境变量。

变量只在实例首次启动时决定默认权限，因为每次启动时只要数据库里没有这条记录，WebUI 就用本次启动的环境变量生成并保存它。

记录通过以下四种方式产生：

1. 每次启动：数据库里没有这条记录时，用本次启动时的变量保存它。
2. 管理员在「默认权限」中保存。
3. 管理员导入的配置文件（「设置」→「管理员」→「数据库」→「导入配置文件」）含 `user.permissions` 这一键。
4. 旧版配置迁移：数据库迁移 `3ff2c63645b8` 把旧版整块配置拆成逐键记录时，旧配置中有这一键。

因此分两种情况：

- **空数据库的新实例**：用写有九个变量的 overlay 首次启动即可，无需下面的界面操作；仍需做[验证](#验证)。
- **已经启动过的实例**：记录早已存在。改变量、重启、在原有数据库上重新执行 `deploy/up.sh` 都不算首次启动，九项权限保持原样。

## 已经启动过的实例：在管理员面板保存一次

在已经启动过的实例上（包括局域网实例），必须在管理员面板的默认权限中保存一次：

1. 以管理员登录，打开「管理员面板」→「用户」→「用户组」（地址 `/admin/users/groups`）。
2. 点击列表底部的「默认权限」（说明为「用于所有具有“用户”角色的用户」）右侧的「编辑」，打开「编辑默认权限」对话框。
3. 在「工作空间权限」下打开「访问模型列表」「访问知识库」「允许访问“技能”」。「允许访问“技能”」的悬浮提示是「警告：启用此功能将允许用户在服务器上上传任意代码」，这是预期的。
4. 在「共享权限」下，对三类分别先打开分享，再在分享打开后出现的选项中打开公开分享：
   - 先打开「分享模型」，再打开「模型公开分享」；
   - 先打开「分享知识库」，再打开「公开分享知识库」；
   - 先打开「分享“技能”」，再打开「公开分享“技能”」。
5. 其余开关保持原样；智能体平台不需要「访问提示词」「访问工具」。点击「保存」，看到提示「默认权限更新成功」。

已登录的员工刷新页面或重新登录后，新的默认权限生效。

## 验证

验证必须用一个不属于任何用户组的普通用户：角色为「用户」，不是管理员。管理员不受这些权限限制，用管理员账号验证不能说明任何问题。在「管理员面板」→「用户」→「用户组」中逐个查看成员，确认该账号不在其中；设置了「默认用户组」（「设置」→「管理员」→「身份验证」）时，新建的账号，无论自行注册还是由管理员添加，都会被自动加入该组。

用这个账号登录后检查：

1. 侧边栏能看到「工作空间」入口。
2. 进入「工作空间」后，能打开「智能体」「技能」「知识库」三个标签。
3. 在「知识库」标签点击「创建」，在弹出的「创建知识库」对话框中，可见性下拉框提供「公共」选项。检查后点击「取消」即可，不必真的创建。

用户的实际权限是默认权限与其所属全部用户组权限的合并，任一处打开即为打开。所以用户组权限可以让某个用户的验证通过，而默认权限仍然关闭；同组以外的员工仍然没有这些权限。这就是验证账号必须不属于任何用户组的原因。

## 「私有」的智能体目前仍对所有员工可见

overlay 同时设置了 `BYPASS_MODEL_ACCESS_CONTROL: "true"`（让每个员工都能看到所有供应商模型）。在它被移除之前，员工创建后保持「私有」的智能体仍会出现在每个员工的模型列表中，每个员工都能使用。这一旁路将由 [#1059](https://github.com/DankerMu/open-webui/issues/1059)（WP2）移除。
