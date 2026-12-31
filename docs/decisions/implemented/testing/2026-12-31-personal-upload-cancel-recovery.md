---
id: 2026-12-31-personal-upload-cancel-recovery
title: 在删除原件和索引时分别中断个人上传撤销
kind: testing
status: implemented
date: 2026-12-31
supersedes: none
references: webui-agent-knowledge D4, DankerMu/open-webui#1450
---

# 在删除原件和索引时分别中断个人上传撤销

## Decision

[个人上传撤销](../feature/2026-12-31-personal-knowledge-uploads.md)先写撤销标记，再清理私有目录。用真实会话上传文件，在隔离目录删除原件或索引时记录标记和剩余文件，再让该次删除报错。前者应留下原件、索引和记录，后者只留下索引和记录。首次取消和重试分别走回执或原版本加幂等键，两处故障共验证八种组合。

在原身份仍有效时重放上传，检查 409 和磁盘残留。随后重建同 ID 智能体，用同一键上传不同内容。每次重试旧撤销都要核对旧目录消失、标记保留，新原件、索引和记录逐字节不变，且新上传可取回相同的文件 ID 和回执。

## Alternatives considered

只检查 DELETE 的 204 会漏掉未清理的文件。替换整个撤销方法会绕过来源核验和标记写入。等智能体重建后再重放旧上传，过期版本本身就会被拒，无法证明撤销生效。

## Consequences

`make test-backend` 覆盖已处理、未提交的暂存文件在删除报错后的请求重试。目录结构或删除顺序调整时须同步检查故障位置。这些用例不模拟断电，也不验证提交与撤销并发。
