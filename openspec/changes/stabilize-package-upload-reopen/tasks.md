## 1. 首传和再次上传

- [x] 1.1 先复现成功通知仍在且指针可能暂停消失的情况。核对上传回执，按通知实际状态恢复正常点击，再次打开弹窗。禁止强制点击、固定睡眠和放宽时限。
- [x] 1.2 受控触发再次点击失败，验证原始点击错误可定位，仅清理本轮员工和包，不误删其他数据。保留首传、409、400、413、同名替换和管理员路径原断言。

## 2. 验证

- [x] 2.1 执行 `make verify-ui-ocu-repeat SPEC=ocu-skill-upload.e2e.ts REPEAT=3`。同栈 `make verify-ui-ocu` 确认混合列表初始总数仍为 4，无残留和意外错误。
- [x] 2.2 检查改动格式、`make lint-scoped`、`make anti-drift`、`make doc-gate`、`make decisions-verify`，更新相关验收说明。

Shared state 和 Error handling 对照成功、操作失败与清理归属。Legacy compatibility 保留管理员用例和下游计数。Documentation 描述证明边界。不改 API、配置、文件格式、权限、资源限制、依赖或部署。
