---
id: 2026-12-24-private-skill-uploads
title: 脚本包默认私有，按名称和创建标识区分首传、重建与替换
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1289
---

# 脚本包默认私有，按名称和创建标识区分首传、重建与替换

## Problem

[原上传流程](2026-11-07-ocu-uploaded-skills.md)自动授权给所有用户。两个首传竞争同一个名字时，等待写锁的一方可能在取得锁后直接覆盖先提交的包。

## Decision

管理员首传或重建时，名称、归属、随机创建标识和 ZIP 同事务提交，清除残留授权、个人添加和关闭记录。公开仍需显式授权。重建保留仍存在的原账号归属，只有原账号已删除才转给管理员。

先记录观察到的[名称占用](2026-12-24-skill-install-and-name-owner.md)。空缺时以主键竞争插入，已有记录时按创建标识做条件更新，取得 SQLite 写锁或 PostgreSQL 行锁。冲突返回 409。拿到写权后再判断包是否存在。原地替换沿用包的真实创建者，补齐未登记的存量名称，保留创建标识和个人状态。

## Alternatives considered

先更新包再试插入会让竞争的首传变成替换。只查名称而不比较创建标识，无法识别等待期间完成的同名重建。

## Consequences

普通替换不会撤销已公开包的授权。[删除脚本包](2026-12-24-skill-delete-reservation.md)也要先取得同一名称的写权。旧版服务会自动公开首次上传，回退时须先停用上传。[员工上传](2026-12-25-employee-skill-upload.md)沿用这组事务规则。
