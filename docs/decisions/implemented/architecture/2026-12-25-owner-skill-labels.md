---
id: 2026-12-25-owner-skill-labels
title: 脚本包所有者可修改显示名，员工响应只含个人条目
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1297
---

# 脚本包所有者可修改显示名，员工响应只含个人条目

## Problem

[原显示名接口](2026-11-11-ocu-skill-display-name.md)只允许管理员写入，成功后会返回授权列表。员工也能上传脚本包后，所有者需要修改显示名，但无权查看其他人的授权。另一个风险在于，等待中的写操作可能把旧显示名写到同名重建的包上。

## Decision

沿用原接口、请求体和校验规则。写入与[删除](2026-12-24-skill-delete-reservation.md)共享名称锁和创建标识检查。锁内确认员工仍是所有者且持有 `workspace.skills`。失权的所有者和可读的其他员工收到 403，不可见、缺失或已重建的包返回 404。

在同一事务内修改显示名并读取响应。员工只收到英文名、描述、显示名和本人实际的启用状态，管理员仍收到含授权的管理项。旧包缺少名称登记时，按真实创建者补齐。提交失败时连同登记一起回滚。

## Alternatives considered

只在路由入口判断所有者，无法发现等待期间的权限变化。提交后再按英文名读取授权，可能把重建包的授权放进旧包的响应里。

## Consequences

管理员原有客户端继续使用同一接口。修改显示名无需读取 ZIP，不改变创建标识、内容更新时间、权限或个人选择。内部清单仍只用英文名。
