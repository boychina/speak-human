# 测试环境账号迁移

原文: before\.md

## 30 秒速览

测试环境认证将切换，个人账号自动迁移，服务账号须人工登记。 [3](evidence.md#src-window)·[5](evidence.md#src-personal)·[6](evidence.md#src-service)

### 关键结论

- 仅涉及 test- 前缀的 17 个服务，生产不受影响。 [1](evidence.md#src-scope)·[2](evidence.md#src-prod)
- 12 月 18 日起未登记的服务账号调用返回 401。 [8](evidence.md#src-failure)

## 3 分钟看懂

### 个人账号自动迁移，服务账号走人工登记 [5](evidence.md#src-personal)·[6](evidence.md#src-service)·[8](evidence.md#src-failure)

```mermaid
flowchart TD
  n0["账号迁移"]
  n1["个人账号"]
  n2["服务账号"]
  n3["自动迁移"]
  n4["人工登记"]
  n0 --> n1
  n0 --> n2
  n1 --> n3
  n2 --> n4
```

### 要做什么

- 提前装好身份验证器；切换后重新登录并绑定多因素认证（MFA）。 [7](evidence.md#src-mfa)·[4](evidence.md#src-token)
- 服务负责人须在 12 月 17 日 18:00 前到权限平台登记（预计 9 个账号）。 [6](evidence.md#src-service)

### 风险

- 建议在窗口期避免执行批量任务和定时任务，以免令牌失效导致任务中断。 [10](evidence.md#src-batch)

### 原文未说清楚的事

- 服务账号名单和登记成功标准是什么？ — 避免漏登记。 [6](evidence.md#src-service)
- 回滚后需重新登记吗？ — 原文只说明配置状态。 [9](evidence.md#src-rollback)·[6](evidence.md#src-service)

## 按需深入

[细节、依据与自检](evidence.md)

如有冲突，以原文为准。
