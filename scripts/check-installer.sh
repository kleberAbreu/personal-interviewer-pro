#!/usr/bin/env bash
# Exercise upgrades against a disposable shallow clone without contacting GitHub.
set -euo pipefail
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
repo="$scratch/upstream"
export INTERVIEW_PRO_HOME="$scratch/local install"
export INTERVIEW_PRO_BIN_DIR="$scratch/bin"
export INTERVIEW_PRO_REPO_URL="file://$repo"
export INTERVIEW_PRO_BRANCH=main
export PATH="$INTERVIEW_PRO_BIN_DIR:$PATH"
mkdir -p "$INTERVIEW_PRO_BIN_DIR"
# CI builds the real app separately. Avoid installing dependencies in this fixture.
printf '#!/usr/bin/env bash\nexit 0\n' > "$INTERVIEW_PRO_BIN_DIR/npm"
chmod +x "$INTERVIEW_PRO_BIN_DIR/npm"
git init -q -b main "$repo"
git -C "$repo" config user.name "Installer test"
git -C "$repo" config user.email "test@example.invalid"
echo .env.local > "$repo/.gitignore"
echo 'SETTING=' > "$repo/.env.example"
echo v1 > "$repo/version"
git -C "$repo" add .
git -C "$repo" commit -qm initial
bash scripts/install.sh
app="$INTERVIEW_PRO_HOME"
test -x "$INTERVIEW_PRO_BIN_DIR/interview-pro"
test "$(git -C "$app" rev-parse --is-shallow-repository)" = true
test "$(ls -l "$app/.env.local" | cut -c2-10)" = 'rw-------'
echo 'SETTING=preserve' > "$app/.env.local"
echo notes > "$app/notes.txt"
echo v2 > "$repo/version"
git -C "$repo" commit -qam upgrade
bash scripts/install.sh
test "$(cat "$app/version")" = v2
test "$(cat "$app/.env.local")" = 'SETTING=preserve'
test "$(cat "$app/notes.txt")" = notes
echo edited > "$app/version"
if bash scripts/install.sh; then exit 1; fi
test "$(cat "$app/version")" = edited
git -C "$app" -c user.name=Test -c user.email=test@example.invalid commit -qam local
if bash scripts/install.sh; then exit 1; fi
test "$(cat "$app/version")" = edited
echo 'Installer checks passed.'
