#!/bin/sh
# 统一入口:用 Node 运行 TypeScript 脚本或测试。
#   ./tools/run.sh tools/check-levels.ts
#   ./tools/run.sh --test tests/*.test.ts
# 优先用系统 node;Linux 开发机没有时,借用 Playwright 自带的 node(无需安装)。
DIR=$(cd "$(dirname "$0")" && pwd)
if command -v node >/dev/null 2>&1; then
  NODE=node
else
  NODE=$(python3 -c "import playwright,os;print(os.path.join(os.path.dirname(playwright.__file__),'driver','node'))")
fi
exec "$NODE" --no-warnings --import "$DIR/register.mjs" "$@"
