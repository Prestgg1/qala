#!/bin/sh
# A fake "agent" for testing the runner's plumbing without an LLM: copies the task's reference solution into the app
# and runs one native build, like an agent checking its work would.
#   bun evals/run.ts --agent "sh $PWD/evals/agents/copy-reference.sh {task} {dir}"
set -e
evals="$(cd "$(dirname "$0")/.." && pwd)"
cp -R "$evals/tasks/$1/solution/." "$2/"
cd "$2"
qala build > /dev/null
echo "copied the reference solution of $1 and built it"
