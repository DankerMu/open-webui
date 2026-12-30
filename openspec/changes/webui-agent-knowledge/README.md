# Plan 3 WP4 · 智能体知识库模式与召唤准备

[总任务 #1439](https://github.com/DankerMu/open-webui/issues/1439) 跟踪实施进度。本文记录拆分时的边界，完成状态以 GitHub 为准。见[提案](proposal.md)、[设计与验收边界](design.md)和[分组任务](tasks.md)。

## 使用者配置一次

使用者给同一个智能体选过资料后，在不同对话和团队里复用这一份选择。后台按请求复核读取权。仅缺项时提示准备，允许跳过。文件在保存时才上传。取消只清理本次无人引用的暂存文件，已提交的原件受保护。

## 实施顺序

共 41 组，70 条直接依赖。无前置任务的是 [#1440](https://github.com/DankerMu/open-webui/issues/1440)、[#1441](https://github.com/DankerMu/open-webui/issues/1441)、[#1442](https://github.com/DankerMu/open-webui/issues/1442)、[#1444](https://github.com/DankerMu/open-webui/issues/1444)。同文件改动在合并前复核。

- [#1443](https://github.com/DankerMu/open-webui/issues/1443) 去除自配旧绑定时同步限制空配置读取。所有内置读取路径通过实际调用验证后才开放 [#1458](https://github.com/DankerMu/open-webui/issues/1458) 的发布豁免和 [#1460](https://github.com/DankerMu/open-webui/issues/1460) 的使用者入口。
- [#1449](https://github.com/DankerMu/open-webui/issues/1449) 首次开放上传就提供两种撤销方式。[#1451](https://github.com/DankerMu/open-webui/issues/1451) 验证提交与撤销并发，[#1472](https://github.com/DankerMu/open-webui/issues/1472) 用隔离存储验证清理。
- [#1476](https://github.com/DankerMu/open-webui/issues/1476) 验收一次配置跨入口复用，[#1478](https://github.com/DankerMu/open-webui/issues/1478) 验收团队准备。成员执行与对外服务另属后续工作包。

| 组  | Issue                                                       | 交付项                               | 直接前置                                 |
| --- | ----------------------------------------------------------- | ------------------------------------ | ---------------------------------------- |
| 1   | [#1440](https://github.com/DankerMu/open-webui/issues/1440) | 建立个人配置表                       | 无                                       |
| 2   | [#1441](https://github.com/DankerMu/open-webui/issues/1441) | 隔离智能体模式与全局默认值           | 无                                       |
| 3   | [#1442](https://github.com/DankerMu/open-webui/issues/1442) | 阻断残留作者绑定授予文件读权         | 无                                       |
| 4   | [#1443](https://github.com/DankerMu/open-webui/issues/1443) | 隔离自配残留并默认关闭越界读取       | #1441                                    |
| 5   | [#1444](https://github.com/DankerMu/open-webui/issues/1444) | 区分智能体重建和普通编辑             | 无                                       |
| 6   | [#1445](https://github.com/DankerMu/open-webui/issues/1445) | 随智能体身份清理个人选择             | #1440、#1444                             |
| 7   | [#1446](https://github.com/DankerMu/open-webui/issues/1446) | 在注销账号时清理其个人选择           | #1440                                    |
| 8   | [#1447](https://github.com/DankerMu/open-webui/issues/1447) | 读取本人的有效资料和失效计数         | #1442、#1443、#1445、#1446               |
| 9   | [#1448](https://github.com/DankerMu/open-webui/issues/1448) | 原子替换或清空个人选择               | #1447                                    |
| 10  | [#1449](https://github.com/DankerMu/open-webui/issues/1449) | 仅在可安全撤销时开放个人暂存上传     | #1448                                    |
| 11  | [#1450](https://github.com/DankerMu/open-webui/issues/1450) | 验证暂存清理失败后可恢复             | #1449                                    |
| 12  | [#1451](https://github.com/DankerMu/open-webui/issues/1451) | 让暂存文件随配置一起转正             | #1449                                    |
| 13  | [#1452](https://github.com/DankerMu/open-webui/issues/1452) | 让自配请求先进入受限状态             | #1447                                    |
| 14  | [#1453](https://github.com/DankerMu/open-webui/issues/1453) | 统一有效选择和本轮明确资料           | #1452                                    |
| 15  | [#1454](https://github.com/DankerMu/open-webui/issues/1454) | 限定知识提示和库内检索               | #1453                                    |
| 16  | [#1455](https://github.com/DankerMu/open-webui/issues/1455) | 限定知识文件系统命令                 | #1453                                    |
| 17  | [#1456](https://github.com/DankerMu/open-webui/issues/1456) | 约束按 ID 读取和聊天文件工具         | #1453                                    |
| 18  | [#1457](https://github.com/DankerMu/open-webui/issues/1457) | 限制独立笔记搜索与查看               | #1453                                    |
| 19  | [#1458](https://github.com/DankerMu/open-webui/issues/1458) | 规范化自配定义并启用发布豁免         | #1442、#1443、#1454、#1455、#1456、#1457 |
| 20  | [#1459](https://github.com/DankerMu/open-webui/issues/1459) | 让作者确认随附或使用者自配           | #1458                                    |
| 21  | [#1460](https://github.com/DankerMu/open-webui/issues/1460) | 从卡片为单个智能体配置知识库         | #1448、#1458                             |
| 22  | [#1461](https://github.com/DankerMu/open-webui/issues/1461) | 选择已有的可读单个文件               | #1460                                    |
| 23  | [#1462](https://github.com/DankerMu/open-webui/issues/1462) | 选择已有的可读笔记                   | #1460                                    |
| 24  | [#1463](https://github.com/DankerMu/open-webui/issues/1463) | 在保存时上传个人文件                 | #1451、#1461                             |
| 25  | [#1464](https://github.com/DankerMu/open-webui/issues/1464) | 按直接成员分别配置并共享结果         | #1460                                    |
| 26  | [#1465](https://github.com/DankerMu/open-webui/issues/1465) | 提示并添加绑定的脚本包               | #1460                                    |
| 27  | [#1466](https://github.com/DankerMu/open-webui/issues/1466) | 手动开启已关闭的包                   | #1465                                    |
| 28  | [#1467](https://github.com/DankerMu/open-webui/issues/1467) | 跨成员去重并保留分项结果             | #1464、#1466                             |
| 29  | [#1468](https://github.com/DankerMu/open-webui/issues/1468) | 按准备状态决定是否弹窗               | #1461、#1462、#1463、#1467               |
| 30  | [#1469](https://github.com/DankerMu/open-webui/issues/1469) | 独立打开配置并标记缺项               | #1461、#1462、#1463、#1467               |
| 31  | [#1470](https://github.com/DankerMu/open-webui/issues/1470) | 让直链和已有对话看到缺项             | #1469                                    |
| 32  | [#1471](https://github.com/DankerMu/open-webui/issues/1471) | 验证两个员工的真实配置隔离           | #1448                                    |
| 33  | [#1472](https://github.com/DankerMu/open-webui/issues/1472) | 验证真实文件暂存与撤销               | #1450、#1451                             |
| 34  | [#1473](https://github.com/DankerMu/open-webui/issues/1473) | 证明检索实际使用个人资料             | #1448、#1453                             |
| 35  | [#1474](https://github.com/DankerMu/open-webui/issues/1474) | 验证两轮对话中不同工具组共用同一范围 | #1448、#1454、#1455、#1456、#1457        |
| 36  | [#1475](https://github.com/DankerMu/open-webui/issues/1475) | 验证作者模式切换与发布               | #1459                                    |
| 37  | [#1476](https://github.com/DankerMu/open-webui/issues/1476) | 证明一次配置跨入口复用               | #1468、#1470                             |
| 38  | [#1477](https://github.com/DankerMu/open-webui/issues/1477) | 验证保存才上传和取消保护             | #1463                                    |
| 39  | [#1478](https://github.com/DankerMu/open-webui/issues/1478) | 验证多成员和脚本包的部分成功         | #1468、#1470                             |
| 40  | [#1479](https://github.com/DankerMu/open-webui/issues/1479) | 登记智能体平台边界和验证证据         | #1458、#1471、#1472、#1473、#1474        |
| 41  | [#1480](https://github.com/DankerMu/open-webui/issues/1480) | 说明一次配置和召唤准备               | #1475、#1476、#1477、#1478               |
