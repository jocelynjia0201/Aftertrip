#!/bin/sh
set -eu
cd "$(dirname "$0")/app"
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null || { echo "缺少 $tool，请先检查本机是否已安装。"; exit 1; }
done
if [ "$#" -eq 0 ]; then set -- --open; fi
for py in "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3" python3; do
  if "$py" -B -c 'import sys, PIL, numpy; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
    exec "$py" -B server.py "$@"
  fi
done
echo "需要 Python 3.11 或更高版本，以及 Pillow 和 NumPy。未安装任何软件。"
exit 1
