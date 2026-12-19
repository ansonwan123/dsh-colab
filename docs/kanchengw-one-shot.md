# kanchengw/dsh-collab 一次性跑通脚本（在另一台电脑上执行）

目标是**一次成功**：两台机器都装 DSH 0.2.2-rc.5 + 这个插件，开一个 Git 仓库目录建房，另一边加入，
双方在房间里看到同一条消息。不追求长期兼容。

## 0. 先决条件（两边都要）

- Node.js ≥ 22（`node -v`）
- Git（`git --version`）
- Tailscale 在同一 tailnet（`tailscale ip -4` 各自记下 100.x 地址）
- 一个**已提交过内容的 Git 仓库目录**（房间必须基于 Git 工作区；空目录不行）

## 1. 安装（两边都做，5 分钟）

Windows PowerShell：

```powershell
mkdir C:\dsh-022; cd C:\dsh-022
npm init -y
npm i @deepseek-ai/dsh@0.2.2-rc.5
npx dsh plugin --profile web add @kanchengw/dsh-collab
$env:DSH_HOME = "C:\dsh-022\home"
```

macOS / Linux：

```bash
mkdir -p ~/dsh-022 && cd ~/dsh-022
npm init -y
npm i @deepseek-ai/dsh@0.2.2-rc.5
npx dsh plugin --profile web add @kanchengw/dsh-collab
export DSH_HOME="$HOME/dsh-022/home"
```

### 1.1 必做的补丁（否则 0.2.2 起不来）

它的 bundle patch 里把 `connection` 的 inject 改成了 `[webRuntime, webServer]`，在 0.2.2 上会
解析不到 `webRuntime`，`dsh web` 直接报 `1 required plugin did not activate`。删掉这两行：

PowerShell：

```powershell
$f = "C:\dsh-022\home\profiles\web\node_modules\@kanchengw\dsh-collab\cordis.patch.yml"
$raw = [IO.File]::ReadAllText($f)
$out = $raw -replace "(?ms)^- id: connection\r?\n  inject: \[webRuntime, webServer\]\r?\n\r?\n", ""
[IO.File]::WriteAllText($f, $out, (New-Object System.Text.UTF8Encoding($false)))
```

bash：

```bash
f="$DSH_HOME/profiles/web/node_modules/@kanchengw/dsh-collab/cordis.patch.yml"
python3 - "$f" <<'PY'
import re,sys
p=sys.argv[1]; s=open(p).read()
s=re.sub(r"(?ms)^- id: connection\n  inject: \[webRuntime, webServer\]\n\n","",s)
open(p,"w").write(s)
PY
```

## 2. Host 端（第一台机器）

```powershell
$env:DEEPSEEK_API_KEY = "sk-..."      # 这台自己的 key
cd C:\dsh-022
$env:DSH_HOME = "C:\dsh-022\home"
npx dsh web --port 3090 --no-open
```

打开 `http://127.0.0.1:3090` → 新建会话，选那个 **Git 仓库目录**（工作区必须真实存在且有提交）→
左栏找 **Collab Rooms** → 创建房间 → 连接方式选 **私网 / private network** → 生成邀请（JSON 字符串）。

- 它的协作网关默认就是 `0.0.0.0:4310`，**只服务 `/collab`**，不代理 DSH 界面。
- 放行 4310（参与者要连它）：

  ```powershell
  New-NetFirewallRule -DisplayName "dsh-collab 4310" -Direction Inbound -Protocol TCP -LocalPort 4310 -Action Allow -Profile Any
  ```

- 邀请里带 `gatewayEndpoint`。如果它自动选错网卡（不是 100.x），在插件配置里把
  `advertisedEndpoint` 改成 `ws://<你的 100.x>:4310/collab`，重启。
- 邀请是凭证，**别贴公开渠道**；1 小时有效，可多人使用。

## 3. Participant 端（第二台机器）

同样装好上面第 1 步（含补丁），然后：

```powershell
cd C:\dsh-022
$env:DSH_HOME = "C:\dsh-022\home"
npx dsh web --port 3091 --no-open
```

打开 `http://127.0.0.1:3091` → 左栏 **Collab Rooms** → 粘贴 Host 给的邀请 JSON → 填名字 → 加入 →
等初始快照下载（会显示文件数与总大小）。

## 4. 验证一次成功

1. 两边左栏都有 **Collab Rooms**，房间名一致；
2. Host 在 Activity 里发一条消息，Participant 能看到；反之亦然；
3. 房间面板里能看到 Tasks / Changes / Reviews 三个页签；
4. （可选）Participant 在房间绑定的本地工作区改一个文件 → 提交 ChangeSet → Host 侧看到待审，
   Host apply 后本地文件出现改动。

把第 2 步截图发回来就算这次试跑成功。

## 5. 如果左栏没有 Collab Rooms

先记录，不要乱改：

```powershell
npx dsh --version
# 浏览器 F12 Console 里搜 client-modules / import failed 的报错
```

然后停下回报。它的客户端只适配它声明的版本；0.2.2-rc.5 是它的目标版本，若这里仍不出现，
说明还需要移植它的前端，这不是配置能解决的。

## 6. 回滚

```powershell
# 停服务：关掉窗口 / Ctrl+C
# 删掉整套试验环境（不影响你原来的 DSH）
Remove-Item -Recurse -Force C:\dsh-022
```

若在 macOS/Linux：`rm -rf ~/dsh-022`。
