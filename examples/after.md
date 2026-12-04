# 测试环境账号迁移

原文: before\.md · 读者: 执行者 · 阅读目标: 确认迁移影响与操作截止时间

## 30 秒速览

12 月 15 日晚切换测试环境认证：个人账号自动迁移，服务账号须在 12 月 17 日 18:00 前人工登记。 [window](#src-window) [personal](#src-personal) [service](#src-service)

### 关键结论

- 仅涉及 test- 前缀的 17 个测试服务，生产环境不受影响。 [scope](#src-scope) [prod](#src-prod)
- 未登记的服务账号从 12 月 18 日起调用返回 401。 [failure](#src-failure)

## 3 分钟看懂

### 要做什么

- 提前安装公司统一的身份验证器；切换完成后重新登录，首次登录绑定多因素认证（MFA）。 [mfa](#src-mfa) [token](#src-token)
- 各服务负责人在 12 月 17 日 18:00 前，在权限平台完成人工登记（服务账号预计 9 个）。 [service](#src-service)

### 个人账号自动迁移，服务账号走人工登记 [personal](#src-personal) [service](#src-service) [failure](#src-failure)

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

- 账号迁移 → 个人账号 [personal](#src-personal)
- 账号迁移 → 服务账号 [service](#src-service)
- 个人账号 → 自动迁移 [personal](#src-personal)
- 服务账号 → 人工登记 [service](#src-service)

### 风险

- 建议在窗口期避免执行批量任务和定时任务，以免令牌失效导致任务中断。 [batch](#src-batch)

### 原文未说清楚的事

- 预计 9 个服务账号的完整名单及登记成功判定是什么？ — 负责人需要核对是否漏登记。 [service](#src-service)
- 回滚后服务账号是否需要重新登记？ — 原文只描述配置状态，没有说明登记数据。 [rollback](#src-rollback) [service](#src-service)

## 按需深入

### 细节与约束

- 切换窗口为 12 月 15 日 22:00 至次日 02:00；切换完成后原有访问令牌统一失效。 [window](#src-window) [token](#src-token)
- 平台团队安排专人值守；窗口期异常可在 02:00 前联系 SRE 值班回滚，配置以回滚时状态为准。 [duty](#src-duty) [rollback](#src-rollback)

### 原文依据

<a id="src-scope"></a>
- [scope] 二、实施范围 · 行 11–11: 本次迁移覆盖测试环境中以 test- 为前缀命名的全部 17 个服务。

<a id="src-prod"></a>
- [prod] 二、实施范围 · 行 11–11: 生产环境不在本次实施范围内，相关服务不受任何影响。

<a id="src-window"></a>
- [window] 三、实施安排 · 行 15–15: 本次迁移窗口定于 12 月 15 日 22:00 至次日 02:00。

<a id="src-token"></a>
- [token] 三、实施安排 · 行 15–15: 切换完成后，原有访问令牌将统一失效，需重新登录后方可继续使用。

<a id="src-personal"></a>
- [personal] 三、实施安排 · 行 17–17: 对于个人账号，系统将自动完成迁移，用户无需进行额外操作。

<a id="src-service"></a>
- [service] 三、实施安排 · 行 17–17: 对于服务账号（预计 9 个），由于不涉及交互式登录，无法纳入自动迁移范围，需由各服务负责人于 12 月 17 日 18:00 前在权限平台完成人工登记。

<a id="src-mfa"></a>
- [mfa] 四、注意事项 · 行 22–22: 迁移完成后，首次登录需完成多因素认证（MFA）绑定，请提前安装公司统一的身份验证器。

<a id="src-failure"></a>
- [failure] 四、注意事项 · 行 23–23: 自 12 月 18 日起，未完成登记的服务账号发起的调用将统一返回 401

<a id="src-rollback"></a>
- [rollback] 四、注意事项 · 行 24–24: 如在窗口期内出现异常情况，可在 02:00 前联系 SRE 值班进行回滚，回滚后相关配置以回滚时状态为准。

<a id="src-batch"></a>
- [batch] 五、保障措施 · 行 28–28: 建议各团队在迁移窗口期内避免执行批量任务和定时任务，以免因令牌失效导致任务中断。

<a id="src-duty"></a>
- [duty] 五、保障措施 · 行 28–28: 平台团队将安排专人值守，及时响应迁移过程中出现的各类问题。

### Agent 自检记录

- 示例逐条对照 before\.md；原文未给出额外名单提交日期或登记回执，不补写。

如有冲突，以原文为准。
