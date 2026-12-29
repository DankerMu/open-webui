## 1. 技能管理测试时序

- [x] 1.1 Concurrency / shared state / ordering。记录一次性拦截与持续处理在真实页面的受控对照，区分浏览器发起、Vite 收件、完成与页面渲染，核对停滞位置。首次目标切换拒绝且忙时禁用，提示后本轮列表真实读取成功、开关恢复选中。
- [x] 1.2 Error handling / rollback / partial outputs。用未发起、响应停滞或页面未更新等反例核对分步诊断。模拟失败不误拦后续写入，失败收尾无悬挂，禁止延时规避、放宽超时或自动重试。
- [x] 1.3 Auth / permissions / secrets 与 Legacy compatibility / examples。保留读写隔离、两次真实切换、编辑及持久化、取消零请求、删除失败不改数据、再次确认成功与错误数检查。诊断只含步骤、计数或状态。核查同用例两处路由的目标方法与路径。
- [x] 1.4 重复完整技能管理用例，运行 `make verify-ui SHARD=3/3`，保存截图，确认无意外控制台或页面错误。
- [x] 1.5 Documentation / migration notes。写明复现与证明边界，更新验证矩阵和测试决策。执行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 和 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Resource limits、Release 均不选。只改浏览器验证，不改接口、配置、文件、结构、资源限制或依赖。
