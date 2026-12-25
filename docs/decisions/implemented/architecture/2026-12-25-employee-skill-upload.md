---
id: 2026-12-25-employee-skill-upload
title: 在读取 ZIP 前和取得名称写锁后检查员工上传权限
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1306
---

# 在读取 ZIP 前和取得名称写锁后检查员工上传权限

## Problem

上传体最大 50 MB。若等到 ZIP 校验后再检查资格，无权上传的用户也能触发读取和解压。反过来，上传者可能在传输或等待名称写锁时失去管理权限。

## Decision

沿用原有裸 ZIP 接口。先核验会话，管理员可直接上传，员工必须有 `workspace.skills`。通过后才读取请求体，并执行同样的大小、路径、保留名和内容校验。

取得[名称写锁](2026-12-24-private-skill-uploads.md)后复核员工管理资格。员工只能新建未占用的名称、替换本人在用的包或重建本人保留的名称。按用户 ID 核对归属。其他账号使用同名时统一返回 409，不透露所有者。管理员代替换保留原主。

## Alternatives considered

- 只在路由入口查一次权限，无法阻止等待期间被撤权的用户提交。
- 用读授权或邮箱判断归属会允许同事或使用旧邮箱的新账号接管原包。

## Consequences

首传和重建默认私有。员工发布后，其他读者仍须[自行添加](2026-12-25-personal-skill-installation.md)才会在未关闭时进入内部清单，管理员读取绕过也不改变这一点。管理列表和定向授权仍限管理员。部署需使用[配套的 OCU 客户端](2026-12-25-ocu-skill-center-pin.md)。
