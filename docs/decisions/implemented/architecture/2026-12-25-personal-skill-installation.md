---
id: 2026-12-25-personal-skill-installation
title: 个人添加与移除按技能类别和资源键串行写入
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1295
---

# 个人添加与移除按技能类别和资源键串行写入

## Problem

读取授权可能在员工选中条目后被撤销。若检查与写入分开，删除后可能留下个人添加记录，或把旧选择写给同名重建的私有包。

## Decision

`PUT /api/v1/skill-center/{kind}/{key}/install` 只接受布尔值 `added`，身份取自已验证会话。操作与[原生删除](2026-12-25-native-skill-deletion.md)或[脚本包删除](2026-12-24-skill-delete-reservation.md)使用同一把资源写锁。持锁后按[中心查询](2026-12-25-skill-center-query.md)复核读权限。只在目标状态不同的时候增删当前用户、类别和资源键对应的记录。同一事务中取回条目，不加载正文或 ZIP。

原生 ID 可以复用。每次新建时，服务端在原生技能的 `meta` 中写入随机标识 `_creation_id`，普通编辑保留该标识，客户端不能指定它，响应也不包含它。个人操作在等待写锁前后核对这一标识。若目标消失或被替换，旧请求返回 404。存量行没有标识也可以正常操作，重建后新行一定带有标识。删除不保留原生名称或标识。

## Alternatives considered

- 先根据浏览器列表判断是否可读，无法排除等待期间的删除与撤权。
- 以个人开关表示添加状态，会让移除再添加的用户失去原来的关闭选择。
- 只比较所有者和秒级创建时间，无法区分同一用户在一秒内用同一 ID 重建的两个技能。

## Consequences

重复请求不会产生重复记录。失去读权后，添加和移除都返回 404，恢复读权后原选择再次可见。真实删除会清理所有用户对这一类别和键的添加，不影响另一类别的同键条目。
