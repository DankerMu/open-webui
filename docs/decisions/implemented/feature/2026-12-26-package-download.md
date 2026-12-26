---
id: 2026-12-26-package-download
title: 技能卡片按会话下载脚本包原件
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1318
---

# 技能卡片按会话下载脚本包原件

## Problem

员工可能要先检查包再添加。卡片显示名可改，加载之后读权限或当前账号也可能改变。

## Decision

卡片用英文键调用[个人读取接口](../architecture/2026-12-25-session-skill-download.md)，沿用脚本包客户端的会话认证与失败处理。要求返回 200、ZIP 类型、对应英文附件名和非空内容。浏览器直接保存响应字节，沿用[说明型下载](2026-12-26-native-skill-download.md)的会话复核、错误提示与对象 URL 释放逻辑。

## Alternatives considered

- 直接打开下载地址无法在保存前核对附件和当前页面会话。
- 内部下载使用服务端身份，不能核对员工的个人读取权。
- 重新打包会改变文件字节和摘要。

## Consequences

下载不写入个人选择。撤权或网络中断后可重试。服务端在上传时校验 ZIP，浏览器不解包。验收测试将下载的字节和摘要与原件比对，运行时无需请求额外清单。
