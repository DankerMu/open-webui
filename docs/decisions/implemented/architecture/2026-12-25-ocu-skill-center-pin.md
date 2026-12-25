---
id: 2026-12-25-ocu-skill-center-pin
title: 固定支持脚本包隔离与智能体绑定的 OCU 版本
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1304
---

# 固定支持脚本包隔离与智能体绑定的 OCU 版本

## Problem

WebUI 的[内部下载接口](2026-12-24-skill-registry-download-identity.md)已要求创建标识和摘要。旧客户端只按名称下载，无法区分原地替换和同名重建。旧过滤器也无法根据本次技能清单判断智能体绑定是否可用。

## Decision

WebUI 的 `constraints.yaml` 将 `ocu_checkout.sha` 固定到 [OCU #315 的合并提交](https://github.com/DankerMu/open-computer-use/commit/a4f798e95302202f47895b31aad45911852a2e9a)。CI 检出该版本，浏览器验证按同一提交取出 Computer Use 和视频过滤器，逐字节核对 Git 对象后安装。缺少提交或文件时验证失败。

- [OCU #312](https://github.com/DankerMu/open-computer-use/pull/312) 下载时携带创建标识与摘要，解压前核验 ZIP。宿主缓存和挂载源按 `generations/{generation}/{name}` 隔离，容器内仍只读挂载到 `/mnt/skills/user/{name}`。原地替换保留目录，同名重建另用目录。离线时只能复用该用户清单允许且已验证的同代缓存。
- 同一用户的两个刷新请求按发起顺序协调，旧响应不能覆盖较新的撤权结果。新决定保存失败时，旧授权保持不可用，直到下一次成功刷新。刷新仍在进行时，异步读取限时等待，超时返回 503。此时创建沙箱也会在调用 Docker 前返回 503，允许重试，避免永久漏挂。
- [OCU #313](https://github.com/DankerMu/open-computer-use/pull/313) 先截断动态描述，再替换 XML 1.0 禁用字符并转义文本，随后在清单根元素下一行标记编码格式。[OCU #314](https://github.com/DankerMu/open-computer-use/pull/314) 仅从本次注入的唯一有效标记清单匹配智能体绑定，核对名称及完整用户路径。手选优先，同名只追加一次指令，普通模型仍只处理手选。

## Alternatives considered

- 跟随本地分支或复制过滤器会让本地验证和 CI 使用不同源码。
- 只按内容摘要隔离目录无法区分同一 ZIP 的两次创建。仅按名称匹配提示正文又可能把描述里的示例误作实际可用项。

## Consequences

[OCU #315](https://github.com/DankerMu/open-computer-use/pull/315) 用受控注册表、真实临时目录和模拟 Docker 客户端核对了旧目录内容与新容器卷参数。它没有启动容器。`make verify-ui-ocu` 加载固定过滤器，验证既有手选和视频开关。真实 OCU 客户端与 WebUI 注册表的交接由 [#1305](https://github.com/DankerMu/open-webui/issues/1305) 单独验证。

两仓必须配套升级，禁止混用中间版本。升级前暂停写入、停用旧客户端、清理无创建标识的缓存并重建旧沙箱。回滚保留名称归属、创建标识和个人记录，不得恢复仅按名下载。按[操作手册](../../../uploaded-skills.md)核对两端协议后再恢复写入。
