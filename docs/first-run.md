# First successful run

This is the `spec2eval@0.5.0` first-run path. Start from the bundled ready tasks. You need Node.js 24 (or Node 22.13+ within Node 22), npm, Git and Python 3.12+. Node.js 24 also supports development from current `main`. No model, provider account or Docker installation is needed for this trusted fixture demonstration. Installation requires internet access; the fixture run makes no model API calls.

## Windows: WSL 2

Native PowerShell, Command Prompt and Git Bash are not supported runtimes. In **PowerShell as Administrator**, install Ubuntu 24.04:

```powershell
wsl --install -d Ubuntu-24.04
```

Restart Windows if requested, launch Ubuntu and create its Linux user. Back in PowerShell, confirm version 2 and enter that distribution:

```powershell
wsl --set-version Ubuntu-24.04 2
wsl --list --verbose
wsl -d Ubuntu-24.04
```

These commands follow [Microsoft's WSL installation](https://learn.microsoft.com/en-us/windows/wsl/install) and [version-selection instructions](https://learn.microsoft.com/en-us/windows/wsl/basic-commands). The following commands belong in **Ubuntu Bash**, not PowerShell:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git python3
curl -fsSLo /tmp/spec2eval-nvm-install.sh https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh
bash /tmp/spec2eval-nvm-install.sh
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm install 24
nvm use 24
cd ~
node --version
npm --version
python3 --version
```

The version-manager setup follows the [pinned nvm installation guide](https://github.com/nvm-sh/nvm/blob/v0.40.3/README.md). Keep the working directory in the Linux filesystem. Use Linux Node/npm, not a Windows executable exposed through `/mnt/c`. Continue with the commands below in the same Bash session.

## Install, validate, fix and report

Start in a directory where `spec2eval-first-run` does not already exist. On Linux/macOS, install the prerequisites using your normal package/version manager first. If global npm installation gives `EACCES`, use a user-owned Node installation instead of running the evaluation as root.

```bash
npm install -g spec2eval@0.5.0
spec2eval --version
mkdir spec2eval-first-run
cd spec2eval-first-run
cp -R "$(npm root -g)/spec2eval/examples/tasks" ./tasks
spec2eval validate tasks --concurrency 3
spec2eval run tasks/pagination-cursor \
  --cmd "node -e \"const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))\"" \
  --json --out results.json
spec2eval report results.json --format html --out results.html
```

The version command prints `0.5.0`. Validation should report five tasks with `ok: true`: each bug test fails on its baseline and passes with the reference fix, while required regression tests pass. The pagination candidate should produce one `PASS`. `results.json` is the machine-readable record; `results.html` is the report. The source fixture remains unchanged because the command edits a temporary candidate workspace.

Open the report using the command for your system:

```bash
# Desktop Linux
xdg-open results.html
# macOS
open results.html
# WSL 2: opens the folder in Windows Explorer; double-click results.html
explorer.exe "$(wslpath -w "$PWD")"
```

If no graphical opener is available, serve only this reviewed demo directory:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Open `http://localhost:8000/results.html` in your browser; press Ctrl+C to stop. On a remote headless machine, copy the report to your computer or use an SSH tunnel. Do not serve private task packs or experiment artifacts.

This known source replacement demonstrates grading, not an AI capability. Local mode is **not a sandbox**: use only trusted tasks and commands. Hidden tests and reference patches are omitted from the candidate workspace, but a malicious same-user local process can reach other host files. See [SECURITY.md](../SECURITY.md) before evaluating untrusted code. The separate real-model pilot remains [0/10 solved for both configurations](reviews/real-pilot-v0.4.md).

Next: [recording → reviewed task → CI](suite.md), [task authoring](task-authoring.md), or [repeated experiments](experiments.md). `npm run demo` belongs to a source checkout; it is not a command inside this copied starter directory.
