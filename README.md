# dsh-scheduler

DeepSeek Harness 定时任务插件：cron 表达式 / 一次性时间点触发，执行 shell 命令或投递 webhook，命令结果可选推送到 ServerChan / 钉钉 / 飞书 / 通用 Webhook。

## ✨ 新增功能：LLM/Agent 审查模式

支持在命令执行后，将输出发送给 **LLM API** 或 **完整的 DSH Agent** 进行智能分析，**仅当 AI 判断需要通知时才推送消息**，避免无效打扰。

### 三种审查模式

| 模式 | 说明 | 通知方式 | 适用场景 |
|------|------|----------|----------|
| `none` | 跳过审查，无条件通知 | channel 配置 | 基础定时任务 |
| `llm` | 直接调用 OpenAI 兼容 API | channel 配置 | 简单的输出检查 |
| **`agent`** | **完整 DSH headless agent** | **Agent 自行决定** | **复杂分析、智能通知** |

### Agent 模式：智能通知

**推荐使用 `agent` 模式**——agent 拥有完整的 DSH 能力，并且**自己决定通知方式**：

- 🔧 **工具访问**：shell、文件操作、web 搜索等
- 📢 **通知工具**：`wecom_send`、`dsh-notify`、`dsh-lark-bridge` 等
- 🧠 **长期记忆**：跨会话的记忆和项目上下文
- 📁 **Workspace 上下文**：工作目录、项目文件
- 🎯 **Skills**：可加载的技能包

**Agent 的决策流程**：
1. 分析脚本输出
2. 使用工具进一步调查（可选）
3. 决定是否需要通知
4. **选择最合适的通知工具和渠道**
5. 直接调用通知工具发送消息

## 安装

```sh
dsh plugin --profile <name> add dsh-scheduler
# 或从本地 checkout 安装
cd ~/dsh-scheduler && dsh plugin --profile <name> add .
```

## 配置

在 profile 的 `cordis.patch.yml`（或 `--patch` overlay）中：

```yaml
- id: scheduler
  config:
    enabled: true
    jobs:
      # ==========================================
      # 示例 1：Agent 审查模式（推荐）
      # 定时跑健康检查脚本，agent 分析输出后自行决定是否通知、如何通知
      # ==========================================
      - id: health-check
        cron: '*/30 * * * *'       # 每30分钟检查一次
        timezone: 'Asia/Shanghai'
        task:
          type: command
          command: 'bash check-service.sh'
          review:
            mode: 'agent'           # 使用完整 DSH agent 审查
            profile: 'headless'     # agent 使用的 DSH profile
            prompt: |
              ## 定时任务审查

              以下是一个定时脚本的执行结果，请分析并决定是否需要通知用户。

              ### 脚本信息
              - 退出码: {{exitCode}}
              - 任务 ID: {{jobId}}

              ### 脚本输出
              ```
              {{output}}
              ```

              ### 你的任务
              1. 分析输出内容，判断是否存在异常、错误或需要关注的问题
              2. 如果需要，使用工具进一步调查（如查看日志、检查服务状态等）
              3. 如果发现异常，**直接使用通知工具**（如 wecom_send、dsh-notify 等）通知用户
              4. 如果一切正常，无需通知，直接回复 "OK: <简要原因>"
              5. 不要修改任何文件
          # channel 是可选的 fallback——如果 agent 已自行通知，不会重复推送
          # 如果 agent 没有通知但应该通知，会通过 fallback channel 推送
          # channel:
          #   type: serverchan
          #   url: 'https://sctapi.ftqq.com/<SENDKEY>.send'

      # ==========================================
      # 示例 2：Agent 模式 + 企业微信通知
      # agent 使用 wecom_send 直接推送到企业微信
      # ==========================================
      - id: server-alert
        cron: '*/5 * * * *'        # 每5分钟检查
        task:
          type: command
          command: 'curl -sf http://myserver:8080/health || echo "SERVICE_DOWN"'
          review:
            mode: 'agent'
            profile: 'headless'
            notifyTools: ['wecom_send']  # 提示 agent 可用的通知工具
            prompt: |
              检查服务器健康状态。
              输出: {{output}}
              退出码: {{exitCode}}
              如果服务异常，使用 wecom_send 通知我，说明问题。
              如果正常，回复 "OK: 服务正常"。

      # ==========================================
      # 示例 3：LLM 直接审查（轻量级）
      # 适合简单的输出检查，不需要 agent 上下文
      # ==========================================
      - id: quick-check
        cron: '*/10 * * * *'
        task:
          type: command
          command: 'curl -s http://localhost:8080/health'
          review:
            mode: 'llm'
            endpoint: 'https://api.deepseek.com/v1/chat/completions'
            apiKey: 'sk-your-api-key'
            model: 'deepseek-chat'
            prompt: |
              分析以下健康检查输出：
              退出码: {{exitCode}}
              输出: {{output}}
              异常回复 "NOTIFY: <原因>"，正常回复 "OK: <原因>"
            notifyWhen: 'keyword'
            notifyKeywords: ['NOTIFY']
          channel:
            type: generic
            url: 'https://your-webhook.example.com/notify'

      # ==========================================
      # 示例 4：秒级精度 + Agent 审查
      # 每秒检查，agent 智能判断是否需要通知
      # ==========================================
      - id: high-freq-monitor
        cron: '*/1 * * * * *'       # 6位cron，首位为秒
        task:
          type: command
          command: 'curl -s http://localhost:8080/status'
          review:
            mode: 'agent'
            profile: 'headless'
            agentTimeoutMs: 60000   # 1分钟超时
            prompt: '检查服务状态: {{output}} (退出码: {{exitCode}})。异常使用通知工具通知我，正常回复 OK。'
          channel:
            type: feishu
            url: 'https://open.feishu.cn/open-apis/bot/v2/hook/<HOOK>'

      # ==========================================
      # 示例 4：无审查，无条件推送（原始行为）
      # ==========================================
      - id: daily-report
        cron: '0 9 * * *'
        timezone: 'Asia/Shanghai'
        task:
          type: command
          command: 'bash report.sh'
          channel:
            type: serverchan
            url: 'https://sctapi.ftqq.com/<SENDKEY>.send'

      # ==========================================
      # 示例 5：一次性任务
      # ==========================================
      - id: deploy-window
        at: '2026-08-16T09:00:00+08:00'
        task:
          type: webhook
          url: 'https://example.com/hook'

      # ==========================================
      # 示例 6：基础心跳（无通知，仅执行）
      # ==========================================
      - id: heartbeat
        cron: '*/5 * * * *'
        task:
          type: webhook
          url: 'https://example.com/hook'
          payload: { text: 'dsh alive' }
```

### 字段说明

| 字段 | 说明 |
| --- | --- |
| `jobs[].cron` | 5/6 位 cron 表达式（可含秒字段）；与 `at` 二选一 |
| `jobs[].at` | ISO 8601 时间戳，一次性任务；与 `cron` 二选一 |
| `jobs[].timezone` | 可选，IANA 时区名（如 `Asia/Shanghai`），仅 cron 生效 |
| `jobs[].task.type` | `command`（执行 shell 命令）或 `webhook`（POST JSON） |
| `jobs[].task.command` | 要执行的命令；`cwd` 可选工作目录 |
| `jobs[].task.channel` | 可选，命令结果投递通道：`serverchan` / `dingtalk` / `feishu` / `generic` |
| `jobs[].task.review` | **可选**，审查配置（见下表） |
| `jobs[].task.url` / `payload` | webhook 端点与 JSON 载荷（自动附加 `job` 与 `at` 字段） |

### Review 字段说明

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `review.mode` | `'none'` \| `'llm'` \| `'agent'` | `'none'` | 审查模式 |
| `review.prompt` | string | 内置默认 prompt | 审查 prompt 模板，支持 `{{output}}`、`{{exitCode}}`、`{{stderr}}`、`{{jobId}}` |
| `review.notifyWhen` | `'always'` \| `'keyword'` \| `'never'` | `'keyword'` | 何时通知（仅 `llm` 模式使用） |
| `review.notifyKeywords` | string[] | `['NOTIFY','ERROR','FAILED','CRITICAL','WARNING']` | 触发通知的关键词（仅 `llm` 模式） |

#### 'llm' 模式专用字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `review.endpoint` | string | OpenAI 兼容 API 端点（必填） |
| `review.apiKey` | string | API 密钥 |
| `review.model` | string | 模型名称（默认 `deepseek-chat`） |
| `review.timeoutMs` | number | 请求超时毫秒（默认 30000） |

#### 'agent' 模式专用字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `review.profile` | string | DSH profile（默认 `headless`） |
| `review.agentCwd` | string | agent 工作目录（继承 job 的 cwd） |
| `review.agentTimeoutMs` | number | agent 会话超时毫秒（默认 120000） |
| `review.notifyTools` | string[] | 提示 agent 可用的通知工具（可选） |

### Agent 审查工作流程

```
定时触发 → 执行 shell 命令 → 捕获 stdout/stderr/exitCode
    ↓
构建审查 prompt（带 job 上下文）
    ↓
spawn headless agent 会话（完整 DSH 环境）
  ├── 工具：shell、文件操作、web 搜索、自定义工具...
  ├── 通知工具：wecom_send、dsh-notify、dsh-lark-bridge...
  ├── 记忆：长期记忆、项目上下文
  ├── Skills：可加载的技能包
  └── Workspace：工作目录、项目文件
    ↓
Agent 分析输出，可能使用工具进一步调查
    ↓
Agent 决定是否需要通知：
  ├── 需要 → Agent 直接调用通知工具（选择渠道、格式、内容）
  └── 不需要 → 回复 "OK: <原因>"
    ↓
检查 Agent 是否已自行通知：
  ├── 已通知 → 跳过 fallback channel（避免重复）
  └── 未通知 + 应通知 → 使用 fallback channel（如有配置）
```

## 使用

插件提供模型可见工具 **`scheduler_status`**：列出所有已配置任务、下一次执行时间、上次执行状态与结果。Agent 在对话中询问「有什么定时任务」即可自动调用；任务本身按调度自动触发，无需人工干预。

- cron 任务错过执行窗口（如系统休眠）不会回补刷屏：触发后直接推进到下一次未来时刻。
- 命令执行有 120s 超时与 1 MiB 输出上限；投递失败只记录状态，不影响插件运行。
- 单次执行有重入保护，超长命令不会造成同任务并发。
- Agent/LLM 审查失败时，默认行为是通知用户（fail-closed 安全策略）。

## 开发

```sh
pnpm install && pnpm build
node --import tsx test/scheduler.test.mjs   # 引擎单测（假时钟 + 本地 webhook sink）
```

## License

MIT
