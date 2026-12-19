# 两台机器联调：dsh-colab

写给主机（Win11，`100.96.204.88`）上的操作者。另一台机器要用的说明在
[other-computer-brief.md](other-computer-brief.md)。

## 0. 这一版变了什么

- 插件现在**自带一个监听**（默认 `0.0.0.0:4311`），只服务共享页、房间协议、管理页/加入页。
  **不用再给 `dsh web` 加 `--host`，也不用为了分享重启 DSH**——DSH 主界面仍然只听 127.0.0.1。
- 新增**房间模式**：对方也是一台装了本插件的 DSH，粘邀请 → 把共享目录快照拉到本机 → 在这个页面上提请求。
- 版本要求从「精确 0.2.3-alpha.4」放宽为 **`>= 0.2.2-rc.1 < 0.4.0`**，运行时探测 `sessionController`
  的 create/prompt/wait/state/events，缺 `wait` 就降级轮询，缺 `create` 就复用已绑定该目录的会话。
  本机实测 0.2.3-alpha.4 全部能力可用。

| 地址 | 谁能开 | 用途 |
|---|---|---|
| `http://127.0.0.1:4311/admin` | 仅本机 | 共享管理（建共享、发链接、生成邀请、Git 历史/回退） |
| `http://127.0.0.1:4311/join` | 仅本机 | 加入别人的共享（参与者用） |
| `http://<LAN IP>:4311/colab/p/<id>?k=…` | 持有链接的人 | 访客页（免安装） |
| `http://<LAN IP>:4311/colab/x/<id>?k=…` | 同上 | 访客 API |
| `http://<LAN IP>:4311/room/*` | 持有邀请/成员 token | 房间协议 |

监听配置在插件行 config 里（`listen.enabled/host/port`、`publicUrl`）。端口冲突或想换端口时改 `port`。

## 1. 主机准备（一次）

1. 确认 Tailscale：`tailscale ip -4` → `100.96.204.88`。
2. 放行 4311（第一次监听时 Windows 可能弹窗允许；没弹就手动）：

   ```powershell
   New-NetFirewallRule -DisplayName "dsh-colab 4311" -Direction Inbound -Protocol TCP -LocalPort 4311 -Action Allow -Profile Any
   ```

3. 打开 `http://127.0.0.1:4311/admin`，或 GUI 右上角「共享文件夹」面板。
4. 自检：`curl http://127.0.0.1:4311/health` → `{"ok":true,"protocol":"colab-room/1"}`。

> 注意：`0.0.0.0:4311` 对局域网/Tailscale 开放，但只有 `/colab/p|x`、`/room/*` 是匿名/token 访问；
> `/admin` 与 `/joined` 只接受 loopback，端口暴露不代表管理面暴露。

## 2. 路径 A：访客（对方不装任何东西）

1. admin 页或面板里「Colab Demo」→ 复制 Alice 的链接（形如
   `http://100.96.204.88:4311/colab/p/<shareId>?k=<token>`）。
2. 发给对方，照着 [other-computer-brief.md](docs/other-computer-brief.md) 的 Goal A 跑 3 条请求。
3. 本机验收：

   ```powershell
   cd "C:\Users\chiwa\dsh plugin\colab-demo"
   git log --format="%h %an %s" -n 5
   ```

   期望 `colab(<访客名>): …` 的提交。

## 3. 路径 B：房间（对方也装本插件，版本 ≥ 0.2.2）

对方的 DSH 只要有插件即可，**不需要和本机同版本**（协议版本独立；实测 0.2.3-alpha.4）。

1. 把 `C:\Users\chiwa\dsh plugin\dsh-colab` 整个目录拷给对方（压缩包即可）。
2. 对方按 brief 的 Goal B 安装：`dsh plugin --profile web add <拷过去的目录>`，重启一次 DSH。
3. 本机 admin 页 →「生成邀请」→ 复制邀请字符串，发给对方。
4. 对方打开**自己机器**的 `http://127.0.0.1:4311/join`，粘邀请、选本地目录、填名字 →「加入并拉取快照」。
   期望显示「已加入 …：N 个文件，X KB」。
5. 对方页面出现房间卡片，可以直接在输入框里提请求；本机 agent 执行、提交、答复回传。
6. 对方用自己的 DSH 打开那个本地目录，就能让本地 agent 在副本上工作（本阶段不同步回主机，见 README 的 Stage 3）。

## 4. 路径 C（可选）：kanchengw/dsh-collab

不变：**两端都要 DSH 0.2.2-rc.5** 才有界面。本机是 0.2.3-alpha.4，所以这条要另装一份 0.2.2（见文末），
或者跳过。它已安装但 bundle 停用，重新启用：

```text
plugin_manager action=set_bundle target=@kanchengw/dsh-collab enabled=true
```

## 5. 现象对照

| 现象 | 含义 / 处理 |
|---|---|
| 对方 `curl` 4311 超时 | 不在同一 tailnet / 防火墙 / 监听没起来（看 DSH 日志 `[colab] sharing surface:`） |
| 访客页 403 | token 不对；重新复制链接 |
| 访客页 404 | 共享被 revoke |
| 加入报 `bad-secret` | 邀请过期（共享重建后 secret 会变），让对方用新邀请 |
| 加入报 `protocol` 不一致 | 两端插件版本差太多，把同一份插件目录拷过去 |
| 请求 `owner input needed` | agent 在 DSH 会话里问了问题，去 `Colab · …` 会话里回答 |
| 请求 `Host restarted…` | 重启时该请求在跑；插件启动会自动标记失败，重发即可 |
| 面板不见了 | 客户端 slot 在个别版本可能不挂载，直接用 `/admin` 页 |

## 6. 回滚

```text
plugin_manager action=set_plugin target=include:dsh-colab enabled=false
plugin_manager action=remove_bundle target=dsh-colab
```

停一个共享：admin 页「停止共享」；停整个房间：删共享即可（成员 token 随之失效）。

## 附：另装 DSH 0.2.2-rc.5（仅路径 C 需要）

```powershell
mkdir C:\dsh-022; cd C:\dsh-022
npm init -y
npm i @deepseek-ai/dsh@0.2.2-rc.5
npx dsh plugin --profile web add @kanchengw/dsh-collab
$env:DSH_HOME="C:\dsh-022\home"; $env:DEEPSEEK_API_KEY="sk-..."
npx dsh web --host 100.96.204.88 --port 3091
```

它默认再开一个 `4310` 网关，防火墙需另放行。
