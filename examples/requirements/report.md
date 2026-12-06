# 跨项目权限配置评审

原文: before\.md

## 30 秒速览

本期要缩短内部项目授权耗时，开工前有六项规则待确认。 [1](evidence.md#src-purpose)·[3](evidence.md#src-scope)·[6](evidence.md#src-row-account-model)·[7](evidence.md#src-row-renewal)·[8](evidence.md#src-row-bulk-import)·[9](evidence.md#src-row-approval-timeout)·[10](evidence.md#src-row-delegation)·[11](evidence.md#src-row-duration)

### 关键结论

- 本期不开放生产项目和匿名访问。 [3](evidence.md#src-scope)
- 验收要求是撤回授权立即生效。 [4](evidence.md#src-revoke)

## 3 分钟看懂

### 待拍板

- **原文有冲突**: **账号模型**：沿用一人一账号（产品；原文建议（未定）） [6](evidence.md#src-row-account-model)·[5](evidence.md#src-account-draft)
- **自动续期**：首期关闭（产品；原文建议（未定）） [7](evidence.md#src-row-renewal)
- **批量导入**：仅 CSV（技术负责人；原文建议（未定）） [8](evidence.md#src-row-bulk-import)
- **审批超时**：退回申请人（运营；原文建议（未定）） [9](evidence.md#src-row-approval-timeout)
- **代理审批**：不支持（产品；原文建议（未定）） [10](evidence.md#src-row-delegation)
- **临时权限期限**：24 小时（安全负责人；原文建议（未定）） [11](evidence.md#src-row-duration)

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
