# dsh-scheduler 实现详解

> 定时任务插件：cron / 一次性触发，执行 shell 命令或投递 webhook，结果可推送到 ServerChan / 钉钉 / 飞书 / 通用 Webhook。
> 面向想给 dsh 贡献插件的开发者：记录设计决策、架构分层、以及两个实测踩坑（定时器句柄、keep-alive 连接）。

## 一、目标与范围

- **配置驱动**：任务在 `cordis.patch.yml` 里声明，不提供运行时增删（保持确定性与可审计）。
- **两种调度**：5/6 位 cron 表达式（可选 IANA 时区）；一次性 ISO 时间戳。
- **两种任务**：执行 shell 命令；POST JSON webhook。
- **一个模型可见工具** `scheduler_status`：列出任务、下次执行、上次状态，让 Agent 能回答"有什么定时任务"。
- **零外部服务依赖**：不依赖 MCP、不依赖 dsh jobs 运行时，进程内自洽。

## 二、架构分层

```
src/
  index.ts     插件入口：schema 校验、组装引擎、注册工具
  scheduler.ts 纯调度引擎：状态机、tick、到期判定、错误隔离（不依赖 dsh）
  cron.ts      纯计算 cron 匹配器（无定时器、无隐藏句柄）
  exec.ts      shell 命令执行（超时 + 输出上限）
  deliver.ts   webhook 投递（node:http，Connection: close）
```

核心决策：**引擎不碰任何 dsh API**。时钟、定时器、命令执行器、投递器全部构造注入，因此单元测试用假时钟 + 本地 HTTP sink 即可覆盖调度逻辑，无需拉起 harness。这是 Cordis 插件可测试性的关键——把副作用推到边界。

```ts
new SchedulerEngine({
  jobs,                  // 配置
  now: () => Date.now(), // 可替换为假时钟
  timer: (fn, ms) => {...},  // 可替换为手动驱动
  deliver,               // 可替换为本地 sink
  runCommand,            // 可替换为 fake runner
})
```

## 三、核心设计决策

### 1. 自研 cron 匹配器（弃用 croner）—— 踩坑 ①

最初使用 `croner`。实测发现：**即使 `paused: true`，`new Cron(...)` 实例也会创建内部句柄，使 Node 进程无法退出**：

```
$ node -e "const {Cron}=require('croner'); new Cron('* * * * *',{paused:true},()=>{}); console.log(process._getActiveHandles().map(h=>h.constructor.name))"
cron created, nextRun: ... [ 'Socket', 'Socket' ]
exit=124   # 5s 超时被杀，进程不退出
```

dsh headless 一次性运行靠事件循环排空退出；一个"永不停止"的定时器类库会让任何挂载它的 profile 在 headless 下永久挂起。因此改为自研纯计算匹配器（`src/cron.ts`）：

- 解析 5/6 字段：通配符、固定值、区间、步长、逗号列表、月份/星期英文名。
- **dom 与 dow 双限制时按 OR 匹配**（标准 cron 语义）。
- 时区：`Intl.DateTimeFormat` 计算窗口起点处的固定 UTC 偏移，按偏移平移墙钟计算（长窗口内的 DST 跳变不追踪，文档注明）。
- 纯函数、无任何句柄，**实例不可能阻止进程退出**。

### 2. tick 定时器：裸 setInterval + unref —— 踩坑 ②

最初用 Cordis timer 服务（`ctx.interval`），两个问题：

- Cordis 对 ctx 服务属性有注入门禁：不声明 `inject: ['timer']` 直接访问 `ctx.interval` 会抛 `cannot get property "timer" without inject`。
- 即使注入，ctx.interval 的定时器在 headless 下同样阻止退出（一次性运行要求事件循环排空）。

最终方案：**裸 `setInterval(fn, ms)` + `handle.unref()`**，`ctx.effect(() => () => engine.stop())` 在插件 dispose 时清理。

- `unref()` 保证：即使清理失败，挂着的定时器也不会阻止进程退出。
- `ctx.effect` 是 Cordis 的官方 dispose 钩子（notify 插件的 flush 也用它）。

### 3. webhook 用 node:http + Connection: close —— 踩坑 ③

最初用 `fetch`（undici）。发现 cron 每秒触发时，**keep-alive 连接池的 socket 永不空闲，事件循环永远排空不了**，headless 卡死：

- once 任务：单次 fetch → socket 空闲 4s 后关闭 → 正常退出（实测 4.4s）。
- 每秒 cron：每次 fetch 都在 4s 空闲窗口内 → socket 永不关闭 → 永久挂起。

改为 `node:http/https` + 请求头 `Connection: close`：每次请求完成即断开，不进入连接池。

### 4. schemastery 不是 zod

dsh 用 `@deepseek-ai/schemastery`。常见误区：

| zod | schemastery |
| --- | --- |
| `z.enum([...])` | `z.union([z.const('a'), z.const('b'), ...])` |
| `z.literal('x')` | `z.const('x')` |
| `x.optional()` | 对象字段默认可选，无需 `.optional()` |
| `z.record(...)` | `z.dict(...)` |

注意：`z.string()` 字段解析后是 `string | undefined`，消费端要兜底（我们的引擎对 undefined 字段做了配置错误提示）。

### 5. 错误隔离与重入保护

- 每个 job 独立状态 `{ nextAt, running, lastStatus, lastResult }`；单个任务失败只记 `lastStatus='error'`，不影响其他任务与 tick 循环。
- `running` 标志防重入：命令执行超过一个 tick 周期时不会并发重复触发。
- cron 任务错过窗口（休眠恢复）不会回补刷屏：触发后直接推进到下一次未来时刻。
- 命令执行 120s 超时、1 MiB 输出上限、结果截断 2000 字符。

## 四、tick 数据流

```
ctx.effect 注册的 interval（1s，unref）
  └─ tick()
       └─ 对每个 job：
            now < nextAt? → 跳过
            once 到期 → done=true, fire()
            cron 到期 → fire()，nextAt 推进到未来时刻
  fire()
    ├─ running=true, lastRunAt=now
    └─ execute(task)（异步，void + catch）
         ├─ webhook → postJson(payload + {job, at})
         └─ command → runShell → 可选 deliver(channel, {title, content})
         └─ 更新 lastStatus / lastResult
```

## 五、测试

**引擎单测**（`test/scheduler.test.mjs`，14 场景）：假时钟（`now` 闭包 + 手动 `tick()`）、fake runner、本地 HTTP sink。覆盖：

- once 到期前不触发 / 到期触发一次 / 不重复
- cron 边界触发 / 同窗口不重复
- command 执行 + 结果投递（校验 title/content）
- 失败隔离（状态显示失败，引擎存活）
- 配置错误上报不抛异常

**harness 集成验证**：`dsh --profile headless --patch test/live-patch.yml "回复：收到"`，配置一个 `at`=+3s 的 once 任务 + 每秒 cron，验证：

```
exit=0                                    # 进程正常退出（unref + Connection: close 生效）
{"kind":"once", "job":"live-once", ...}   # once 触发
{"kind":"cron", "job":"live-tick", ...}   # cron 每秒触发 ×2
```

## 六、配置示例

```yaml
- id: scheduler
  config:
    enabled: true
    jobs:
      - id: daily-report
        cron: '0 9 * * *'
        timezone: 'Asia/Shanghai'
        task:
          type: command
          command: 'bash report.sh'
          channel:
            type: serverchan
            url: 'https://sctapi.ftqq.com/<SENDKEY>.send'
      - id: heartbeat
        cron: '*/5 * * * *'
        task:
          type: webhook
          url: 'https://example.com/hook'
          payload: { text: 'dsh alive' }
```

## 七、给贡献者的经验

1. **先想清楚进程生命周期**：dsh 有 web（常驻）、tui（常驻）、headless（一次性）三种 surface。常驻服务类插件（定时器/监听器）必须 `unref` 或事件驱动，否则 headless 永远退不出去。
2. **副作用全部注入**：引擎可测性来自边界抽象，别在纯逻辑里碰 `Date.now()` / `setInterval` / `fetch`。
3. **Cordis 服务访问要声明 inject**：`ctx.interval`、`ctx.logger`、`ctx.tools` 都是服务；不声明就访问会得到清晰报错，声明了但服务缺失则插件保持 PENDING。
4. **错误要带上下文**：工具/任务的报错信息包含"是什么失败 + 为什么 + 怎么修"，Agent 才能自我纠错。
