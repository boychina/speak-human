# 跨项目权限配置评审

原文: before\.md

## 速览

本期要缩短内部项目授权耗时，开工前有六项规则待确认。 [1](evidence.md#src-purpose)·[3](evidence.md#src-scope)·[6](evidence.md#src-row-account-model)·[7](evidence.md#src-row-renewal)·[8](evidence.md#src-row-bulk-import)·[9](evidence.md#src-row-approval-timeout)·[10](evidence.md#src-row-delegation)·[11](evidence.md#src-row-duration)

### 关键结论

- 本期授权仅限内部项目，生产项目和匿名访问均不在范围内。 [3](evidence.md#src-scope)
- 验收要求是撤回授权立即生效。 [4](evidence.md#src-revoke)

## 核心解读

### 待拍板

- **待确认 · 原文有冲突**: **账号模型仍待拍板，正文已写明每人只使用一个账号。** — **原文建议（未定）**：沿用一人一账号 · **拍板人**：产品 [6](evidence.md#src-row-account-model)·[5](evidence.md#src-account-draft)
- **自动续期** — **原文建议（未定）**：首期关闭 · **拍板人**：产品 [7](evidence.md#src-row-renewal)
- **批量导入** — **原文建议（未定）**：仅 CSV · **拍板人**：技术负责人 [8](evidence.md#src-row-bulk-import)
- **审批超时** — **原文建议（未定）**：退回申请人 · **拍板人**：运营 [9](evidence.md#src-row-approval-timeout)
- **代理审批** — **原文建议（未定）**：不支持 · **拍板人**：产品 [10](evidence.md#src-row-delegation)
- **临时权限期限** — **原文建议（未定）**：24 小时 · **拍板人**：安全负责人 [11](evidence.md#src-row-duration)

### 谁负责授权 [2](evidence.md#src-process)

```mermaid
flowchart TD
  n0["管理员申请"]
  n1["项目负责人审核"]
  n2["系统发放"]
  n0 --> n1
  n1 -->|"通过"| n2
```

## 按需深入

[细节、依据与自检](evidence.md)

如有冲突，以原文为准。
