---
id: 2026-12-24-skill-delete-reservation
title: 删除脚本包时保留名称归属，避免误删同名新包
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1290
---

# 删除脚本包时保留名称归属，避免误删同名新包

## Problem

同名脚本包可以用完全相同的 ZIP 重建。只按名字删除时，排队的旧请求可能删掉刚刚重建的私有包。

## Decision

删除与[上传](2026-12-24-private-skill-uploads.md)共享名称写锁和创建标识检查。若等待期间创建标识变化，旧请求返回 404。管理员可以删除任何包。员工必须持有 `workspace.skills`，且用户 ID 等于存活包的 `created_by`。只有读取权或失去管理资格的所有者收到 403，无读取权者收到 404。

同一事务删除包、授权、本类别的个人添加和关闭记录，保留原用户 ID 和最后创建标识。旧服务写入的存活包缺少名称记录时，按真实创建者补齐。管理员清理未知名称的残留状态不留下新占用。

## Alternatives considered

- 直接释放英文名会允许其他员工接管保留名，影响已有的智能体绑定。
- 只比较摘要无法分辨同一 ZIP 的两次创建。

## Consequences

重建仍受原账号归属限制，失败回滚不转移占用。[授权和个人开关](2026-12-24-skill-grant-toggle-ordering.md)沿用相同的写入顺序。此改动不开放员工上传，也不遍历或重写智能体绑定。
