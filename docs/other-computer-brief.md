# 任务说明：在另一台电脑上验证 DSH「共享目录 / 房间」（可直接转给那台机器上的 agent）

你好。你在另一台与主机同一网络（Tailscale）的电脑上。主机跑着 **DeepSeek Harness（DSH）**，
并用插件 `dsh-colab` 共享了一个目录。你有一件必做、一件可选：

- **Goal A（必做）**：用浏览器当「访客」，跑 3 条请求并回报。**不需要装 DSH。**
- **Goal B（可选，仅当派活的人让你装）**：在你的 DSH 上装同一个插件，作为「参与者」加入房间，
  把共享目录的快照拉到本机，再从房间页面提请求。

## 先做环境自检

```bash
node -v            # Goal B 需要 >= 22；Goal A 不需要
git --version
tailscale status   # 与主机同一 tailnet
tailscale ip -4    # 记下你自己的 100.x 地址
```

连通性（把链接换成实际值）：

```bash
curl http://100.96.204.88:4311/health
# 期望：{"ok":true,"protocol":"colab-room/1","plugin":"dsh-colab"}
```

超时就先 `tailscale ping 100.96.204.88`，把结果回报；不要自己改主机的网络/防火墙。

## Goal A：访客测试（必做）

**链接（由派活的人粘贴）：**

```
<GUEST_LINK>
```

1. 用 Chrome/Edge 打开。确认顶部是共享名称，并写着 `Signed in as <你的名字>`。
2. 发第 1 条：

   ```
   在这个共享目录新建 notes/hello-from-<你的名字>.md，只有一行：来自 <你的名字> 的联调测试。
   然后回复一句话。
   ```

3. 观察：`queued` → `agent working…` → `answered`，出现文字答复 + 徽章
   `abc1234  1 file(s), +1 −0`。
4. 发第 2 条（改那一行），期望新 sha；第 3 条（删除该文件），期望再一条提交。
5. 卡住超过 5 分钟或出现红色错误就停下，把原文和截图带回。

### 回传

- 三条请求原文、状态、耗时、短 sha；
- 访客页截图（能看到答复 + commit 徽章）；
- 任何错误的完整文案（不要只写「失败了」）。

### 禁止

- 不要改 `notes/` 以外的文件，不要 `rm -rf`、装依赖、扫描内网；
- 不要把链接发到公开渠道（链接即凭证）；
- 不要访问 `/admin`、`/joined`（那两端只接受你自己机器的 loopback）。

## Goal B：参与者（仅当被要求，且你会装 DSH 插件）

前提：**你的 DSH 版本 ≥ 0.2.2-rc.1**（不必和主机同版本；协议版本独立）。
先确认：`dsh --version`。

1. 安装插件（派活的人会给你一个 `dsh-colab` 目录，或压缩包）：

   ```bash
   dsh plugin --profile web add "<dsh-colab 目录的绝对路径>"
   # 然后重启一次 dsh web
   ```

2. 自检：`curl http://127.0.0.1:4311/health` → `{"ok":true,"protocol":"colab-room/1"}`。
   如果 4311 被占用：改插件配置 `listen.port` 后重启。

3. 打开 `http://127.0.0.1:4311/join`，粘贴派活的人给的**邀请字符串**，选一个本地空目录，
   填名字，点「加入并拉取快照」。期望：`已加入 …：N 个文件，X KB`。
4. 页面下方出现房间卡片；在输入框里发一条请求，等 `answered`。
5. 用你自己的 DSH 打开那个本地目录，本地 agent 可以在副本上工作（本阶段不会自动同步回主机）。

### 回传

```
[环境]
OS / node / dsh 版本 / tailscale ip / curl health 结果

[Goal A]
1) 请求 | 状态 | 耗时 | commit
2) ...
3) ...
截图：…

[Goal B]（如果做了）
安装命令输出 / health 输出 / 加入结果（文件数、大小）/ 一条请求的答复与 commit
本地目录里 ls -R 的前几行

[错误]
原文，没有就写 none
```

## 排查顺序

1. `curl /health` 通不通？→ 网络/端口问题。
2. 链接打开是 403/404？→ token 失效 / 共享被停。
3. 加入报 `bad-secret`？→ 邀请过期，要新的。
4. 加入报 protocol 不一致？→ 两端插件版本差太多，用同一份目录。
5. 请求一直 `queued` / `running`？→ 主机那边有别的请求在跑，或 agent 在等主人回答。
6. 把上述结果连同时间点回报，不要反复重试同一条请求。
