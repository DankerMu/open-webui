---
id: 2026-12-24-uploaded-skill-eligibility
title: 按当前权限、个人添加和关闭记录判断脚本包是否可用
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1292
---

# 按当前权限、个人添加和关闭记录判断脚本包是否可用

## Problem

[原先的启用规则](2026-11-07-ocu-uploaded-skills.md)会把有权读取且未关闭的脚本包全部交给沙箱。员工可能只想查看同事分享的脚本包。管理员还可能因为读取绕过而自动启用他人的私有脚本包。

## Decision

个人列表和内部清单共用同一条包查询。先按[读取规则](2026-12-24-ocu-skill-owner-read.md)筛选，再核对当前所有者、授权和[本人添加记录](2026-12-24-skill-install-and-name-owner.md)。本人拥有的包和当前管理员拥有且向全员开放的包默认可用，其余包需要本人添加。个人关闭优先于这两种来源。

[开关写入](2026-12-24-skill-grant-toggle-ordering.md)在持锁连接上按同一条件计算本次操作后的可用值，只改本人的关闭记录，事务成功才返回结果。注册清单只包含实际可用的包，查询不取 ZIP。

## Alternatives considered

- 根据授权补写添加记录会把他人分享当成本人选择，撤权再授权也无法还原原本的意愿。
- 在开关响应里回显请求值，会让未添加的包看似已启用，实际却无法进入新沙箱。

## Consequences

所有者降为员工或账号消失后，公开的包失去管理员默认资格。已有添加和关闭记录保留，恢复权限时重新生效。现有沙箱不热更新挂载。添加接口、创建标识输出和下载协议另行交付。
