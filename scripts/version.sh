#!/usr/bin/env bash

# Release a new version of uranio on npm.
#
# Usage: bash ./scripts/version.sh <patch|minor|major> [--force]
#
# Steps: check branch and working tree, check npm login, rebuild `.uranio`,
# build and test (golden tests and `.uranio` tests), bump the version in
# package.json, commit, tag, push to origin, npm publish.

set -euo pipefail

cd "$(dirname "$0")/.."

semantic_name=""
force_flag=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --force)
      force_flag="--force"
      shift
      ;;
    patch | minor | major)
      if [ -n "$semantic_name" ]; then
        echo "Unknown argument: $1"
        exit 1
      fi
      semantic_name="$1"
      shift
      ;;
    *)
      echo "Unknown argument: $1. Valid values are [patch, minor, major, --force]"
      exit 1
      ;;
  esac
done

if [ -z "$semantic_name" ]; then
  echo "Missing semantic name parameter. Valid values are [patch, minor, major]"
  echo "Example: bash $0 patch"
  exit 1
fi

current_branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$current_branch" != "master" ]; then
  echo "Error: the release must start from the 'master' branch."
  echo "Current branch: $current_branch"
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "Error: the working tree is not clean. Commit or stash the changes."
  exit 1
fi

echo "Checking npm login status..."
if ! npm whoami --loglevel=error > /dev/null 2>&1; then
  echo "Not logged in to npm."
  npm login
  if ! npm whoami --loglevel=error > /dev/null 2>&1; then
    echo "Error: npm login failed. Aborting."
    exit 1
  fi
fi
echo "Logged in to npm as: $(npm whoami --loglevel=error)"

# Run a step with its output in a log file; print one summary line, or the
# whole log and stop when the step fails. Tests marked `todo` (known issues)
# are counted in the summary and do not fail a step.
run_step() {
  local name=$1
  shift
  local log
  log=$(mktemp)
  if "$@" > "$log" 2>&1; then
    local summary
    summary=$(sed -n 's/^ℹ \(pass\|fail\|todo\) \([0-9]*\)$/\1 \2/p' "$log" | paste -sd ' ' -)
    echo "  ok    $name${summary:+ ($summary)}"
    rm -f "$log"
  else
    cat "$log"
    echo
    echo "Error: step failed: $name (log: $log)"
    exit 1
  fi
}

echo "Building and testing..."
run_step "build .uranio" npm run .uranio:dev:.uranio
run_step "build and golden tests" npm test
run_step ".uranio unit tests" npm --prefix .uranio test

if [ -n "$(git status --porcelain)" ]; then
  echo "Error: the build changed tracked files. Commit them before releasing."
  git status --short
  exit 1
fi

current_version=$(jq -r '.version' package.json)
IFS=. read -r major minor patch <<< "$current_version"

case "$semantic_name" in
  patch)
    patch=$((patch + 1))
    ;;
  minor)
    minor=$((minor + 1))
    patch=0
    ;;
  major)
    major=$((major + 1))
    minor=0
    patch=0
    ;;
esac

new_version="$major.$minor.$patch"

if [ "$force_flag" != "--force" ]; then
  read -r -p "Release $current_version -> $new_version? [y/n] " response
  case "$response" in
    [Yy]*) ;;
    *)
      echo "Release canceled."
      exit 1
      ;;
  esac
fi

jq --arg version "$new_version" '.version = $version' package.json \
  > package.json.tmp && mv package.json.tmp package.json
npm install --package-lock-only --ignore-scripts --loglevel=error

git add package.json package-lock.json
git commit -m "chore: release v$new_version"
git tag -a "v$new_version" -m "v$new_version"

git push origin "$current_branch"
git push origin "v$new_version"

npm publish
