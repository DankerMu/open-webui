---
id: 2026-12-31-personal-file-publication
title: 让个人文件和智能体选择在一次提交中生效
kind: feature
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D4, DankerMu/open-webui#1451
---

# 让个人文件和智能体选择在一次提交中生效

## Decision

使用者把[暂存上传](2026-12-31-personal-knowledge-uploads.md)返回的文件 ID 和已有资料一起交给[配置 PUT](2026-12-31-personal-knowledge-write.md)。服务端按本人、智能体和文件 ID 定位私有记录，核对原身份版本、回执、原件和索引。旧版暂存缺少反查记录时，按原版本、原键和相同内容重放 POST 可以补建。

PUT 沿用模型和账号写锁，再取得本人和目标的文件锁，直至提交或回滚收尾。它按原 ID 在普通存储另存原件，将索引中的有序正文写入文件数据。普通文件登记和整组选择共用数据库事务。提交前将暂存目录移出撤销范围，失败时先查库确认文件未登记，再恢复目录、清除本次副本。提交后仅保留重放记录。即使使用者解绑或删除普通文件，原回执和幂等键也无法删除或重新发布原件。

## Alternatives considered

在保存前直接登记普通文件会让未提交的内容出现在搜索中。仅靠当前配置中的引用判断是否可以撤销，会让解绑后的原件重新进入清理范围。

## Consequences

PUT 响应丢失时先 GET 确认已保存的选择。事务失败可以重用原 ID。数据库和文件系统不能共同提交，若进程在移出目录后崩溃或提交结果无法核实，应保留两处内容，按文件 ID 核对文件行、普通存储与私有记录后再恢复。回退前停写并等在途提交结束，保留已提交文件、选择和私有目录。这里只验证本地存储与 SQLite，向量检索另行验收。
