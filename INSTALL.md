# Install Verbo in Codex

Open your Git repo in Codex and paste this message.

> 请按 https://github.com/taby1on/verbo/blob/main/INSTALL.md 在当前项目里安装 Verbo。

## For the installing agent

Run the commands for the current platform from the user's repo. The installer requires Git, Node.js 22 or newer, and npm. It registers Verbo for this project in `.codex/config.toml`.

**macOS or Linux**

```sh
verbo_tmp="$(mktemp -d)" &&
curl --fail --location --silent --show-error https://raw.githubusercontent.com/taby1on/verbo/mcp-v0.1.1/scripts/install.mjs --output "$verbo_tmp/install.mjs" &&
node "$verbo_tmp/install.mjs" --client codex
```

**Windows PowerShell**

```powershell
$verboInstaller = Join-Path ([System.IO.Path]::GetTempPath()) ("verbo-" + [guid]::NewGuid() + ".mjs")
Invoke-WebRequest -ErrorAction Stop -Uri "https://raw.githubusercontent.com/taby1on/verbo/mcp-v0.1.1/scripts/install.mjs" -OutFile $verboInstaller
node $verboInstaller --client codex
```

When the installer exits successfully, reply in the user's language and end the task.

> Verbo 已安装到当前 Codex 项目。
