## 1. 面板和文件读取

- [x] 1.1 Concurrency / shared state / ordering。用受控的首次工作区读取复现旧版点击已展开入口并关闭面板，记录前后状态和点击次数。修复后验证早到、原竞争时序、晚到，以及确需手动打开的情形。不得盲点第二次、强制操作、写入偏好绕开或放宽时限。
- [x] 1.2 Auth / permissions / secrets。首次和恢复上次选择均须匹配本次目标聊天、文件和 revision 的真实授权链与成功响应。保留 iframe、沙箱、下载地址、无 Office 和无查看器请求检查。错误文件或缺失响应不得通过。证据只保留脱敏信号。
- [x] 1.3 Legacy compatibility / examples 和 Error handling / rollback / partial outputs。逐项复验六个已失败入口。保留非导航、语言、空列表、不可达或关闭状态、显式交互和原有错误检查，不留下未处理的监听失败。
- [x] 1.4 运行 `make verify-ui-ocu-repeat SPEC=ocu-drawio.e2e.ts REPEAT=5 GREP="workspace Files keeps Drawio"`，同栈 5 次通过。运行完整 `make verify-ui-ocu`，若遇整套既有总时限，记录原结果并按 CI 三分片覆盖全套。
- [x] 1.5 Documentation / migration notes。写明时序、文件读取和覆盖边界，更新验证矩阵和测试决策。通过格式、lint-scoped、anti-drift、doc-gate、decisions-verify、严格规格检查。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Resource limits、Release 均不选。仅调整浏览器验证时序，不更改入口协议、文件读写实现、项目配置、字段、资源限制或依赖。
