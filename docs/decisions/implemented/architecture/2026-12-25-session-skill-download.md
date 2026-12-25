---
id: 2026-12-25-session-skill-download
title: 用个人读取权下载脚本包原件
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1293
---

# 用个人读取权下载脚本包原件

## Problem

员工可能要先检查脚本内容，再决定是否添加或启用。个人开关和管理资格都不能替代[当前读取权](2026-12-24-ocu-skill-owner-read.md)。按名称分两次查询权限和 ZIP 时，首次查询授权的包可能已经被删除并同名私有重建。

## Decision

`GET /api/v1/ocu/skills/{name}/download` 要求已验证的用户会话。用同一数据库快照读取组成员关系，按个人列表的权限条件直接选取存活包的 ZIP 字节。缺失和不可读都返回 404。附件名沿用上传时的英文名校验规则，响应禁止缓存。下载不修改添加、开关、授权或名称占用。

## Alternatives considered

- 使用[内部注册表下载](2026-12-24-skill-registry-download-identity.md)会把服务端凭据带入浏览器，也无法判断当前用户是否可读。
- 按可用清单下载会排除尚未添加或已关闭的可读包。
- 使用管理员列表授权会让关闭读取绕过的管理员下载仅可管理的包。

## Consequences

撤销读取权后，新请求拿不到 ZIP。已完成的下载不会被收回。附件名保持为 `{name}.zip`，不随显示名改变。内部下载仍独立校验创建标识和摘要。
