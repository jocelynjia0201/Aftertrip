"""Use the local Codex sign-in. Never handle account credentials in the workbench."""
import os
from pathlib import Path
import shutil
import subprocess


class Problem(Exception):
    """Only these curated errors may be returned to a browser."""


def check(test, message="请检查输入内容。"):
    if not test:
        raise Problem(message)


MODEL = "gpt-6.3-astra"
MAC_CLI = Path("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex")


class Codex:
    def __init__(self):
        self.binary = str(MAC_CLI) if MAC_CLI.is_file() else shutil.which("codex")
        self.env = {k:os.environ[k] for k in ("HOME","PATH","LANG","TMPDIR","USER","CODEX_HOME") if k in os.environ}

    def logged_in(self):
        if not self.binary:
            return False
        try:
            r = subprocess.run([self.binary,"login","status"],capture_output=True,timeout=8,
                               env=self.env,stdin=subprocess.DEVNULL)
            return r.returncode == 0 and b"logged in using chatgpt" in (r.stderr+r.stdout).lower()
        except (OSError,subprocess.SubprocessError):
            return False
