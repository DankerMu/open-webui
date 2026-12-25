---
id: 2026-12-25-skill-center-query
title: 按个人读权限合并两类技能并分页
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1294
---

# 按个人读权限合并两类技能并分页

## Problem

说明型技能和脚本包可以同名。分别分页再拼接会打乱顺序，也可能把仅可管理的私有项计入个人总数。

## Decision

`GET /api/v1/skill-center/` 按类别与资源键区分条目。在同一快照中按读权限筛选，复用[个人可用规则](2026-12-24-uploaded-skill-eligibility.md)，另行判断管理资格。只取列表元数据和所有者 ID、姓名。合并结果按更新时间降序、类别与键升序排列，每页 30 项。

## Alternatives considered

- 分别调用旧接口需要加载正文或授权，无法直接取得合并后的页边界。
- SQLite 的默认小写转换只支持 ASCII，不能统一匹配多语言文本。

## Consequences

无搜索词时由数据库计数和分页。搜索时逐批读取排序后的可见元数据，对名称、显示名和描述做 Unicode 大小写折叠与字面子串匹配，只保留请求页。此路径会扫描符合其余条件的条目。
