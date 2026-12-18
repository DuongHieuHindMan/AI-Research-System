#!/usr/bin/env bash
# Deploys the whole of AppPulse, as committed and pushed, to the internal server, then restarts it.
# Run it in Git Bash from any folder:   bash AppPulse/deploy/deploy-lan.sh   [--skip-tests]
# The only thing typed by hand is the server password (asked once, by ssh).
#
# What it does:
#   1. Refuses to deploy code that is not on GitHub: this machine must be on origin/main, nothing missing, nothing unpushed.
#   2. Runs the tests (skip with --skip-tests).
#   3. Sends every tracked file of AppPulse at HEAD (git archive). .env, data/ and node_modules/ are not in git,
#      so the server keeps its own secrets, database and logs.
#   4. On the server: backs up the current code (keeps the last 10 backups), writes the new files over it,
#      notes the commit in .deployed-commit, lists files the server has that git does not (never deletes them),
#      restarts the systemd service and shows its log.
# Settings can be overridden: DEPLOY_HOST, DEPLOY_USER, DEPLOY_APP, DEPLOY_SERVICE.
set -uo pipefail

HOST="${DEPLOY_HOST:-192.168.100.11}"
APP="${DEPLOY_APP:-/data/longterm/apppulse/app}"
SERVICE="${DEPLOY_SERVICE:-apppulse}"
PORT=3080
SKIP_TESTS=0
[ "${1:-}" = "--skip-tests" ] && SKIP_TESTS=1

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT" || exit 1
LOG="$ROOT/AppPulse/deploy/deploy-lan.log" # not in git (see .gitignore)

pause() { [ -t 0 ] && read -r -p "Nhấn Enter để đóng..." _; }
fail() { echo; echo "✖ $*"; pause; exit 1; }

echo "=== Deploy AppPulse → $HOST:$APP ==="

# 1. Only what is on GitHub goes to the server.
echo "• Kiểm tra code so với GitHub..."
git fetch -q origin || fail "Không fetch được từ GitHub (kiểm tra mạng)."
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = "main" ] || fail "Đang ở nhánh '$BRANCH'. Chỉ deploy từ main: git checkout main"
BEHIND="$(git rev-list --count HEAD..origin/main)"
AHEAD="$(git rev-list --count origin/main..HEAD)"
[ "$BEHIND" = "0" ] || fail "Máy bạn thiếu $BEHIND commit mới trên GitHub. Chạy: git pull   rồi deploy lại."
[ "$AHEAD" = "0" ] || fail "Có $AHEAD commit chưa push. Chạy: git push   rồi deploy lại."
if [ -n "$(git status --porcelain -- AppPulse)" ]; then
  echo "  ⚠ Có thay đổi chưa commit trong AppPulse: chúng KHÔNG được deploy (chỉ deploy commit đã push)."
fi
SHA="$(git rev-parse --short HEAD)"
echo "  Commit: $(git log -1 --format='%h %s' | cut -c1-100)"

# 2. Tests.
if [ "$SKIP_TESTS" = "1" ]; then
  echo "• Bỏ qua test (--skip-tests)."
else
  echo "• Chạy test..."
  (cd AppPulse && node --test tests/ > "$LOG.tests" 2>&1)
  RESULT="$(grep -E '^ℹ (pass|fail) ' "$LOG.tests" | tr '\n' ' ')"
  grep -qE '^ℹ fail 0$' "$LOG.tests" || { grep -E '^✖' "$LOG.tests" | head -10; fail "Test lỗi ($RESULT). Sửa xong mới deploy. Chi tiết: $LOG.tests"; }
  echo "  OK: $RESULT"
fi

# 3–4. One ssh connection, so the password is asked once.
DEFAULT_USER="${DEPLOY_USER:-gp}"
read -r -p "• User đăng nhập server [$DEFAULT_USER]: " U
U="${U:-$DEFAULT_USER}"
U="${U%%@*}" # "gp@192.168.100.11" typed in full is fine too

REMOTE=$(cat <<EOF
set -e
cd "$APP"
PREV=\$(cat .deployed-commit 2>/dev/null || echo 'không rõ')
echo "  Server đang chạy commit: \$PREV"
B=~/apppulse-backup-\$(date +%F-%H%M%S).tgz
tar -czf "\$B" --exclude=./data --exclude=./.env --exclude=./node_modules .
ls -1t ~/apppulse-backup-*.tgz 2>/dev/null | tail -n +11 | xargs -r rm -f
echo "  Sao lưu code cũ: \$B"
LIST=\$(mktemp)
tar -xv > "\$LIST"
echo "  Đã chép \$(grep -vc '/\$' "\$LIST") file."
echo "$SHA" > .deployed-commit
EXTRA=\$(find . -type f ! -path './data/*' ! -path './node_modules/*' ! -name .env ! -name .deployed-commit | sed 's|^\./||' | sort | comm -23 - <(sed 's|/\$||' "\$LIST" | sort))
rm -f "\$LIST"
if [ -n "\$EXTRA" ]; then
  echo "  File có trên server nhưng không có trong git (giữ nguyên, không xoá):"
  echo "\$EXTRA" | head -20 | sed 's/^/    /'
fi
systemctl --user restart "$SERVICE"
sleep 4
echo "  Service: \$(systemctl --user is-active "$SERVICE")"
journalctl --user -u "$SERVICE" -n 12 --no-pager -o cat
EOF
)
B64="$(printf '%s' "$REMOTE" | base64 -w0)"

echo "• Gửi code lên server (nhập mật khẩu server khi được hỏi)..."
{
  echo "=== $(date '+%F %T') deploy $SHA as $U@$HOST ==="
  git archive --format=tar HEAD:AppPulse | \
    ssh -o StrictHostKeyChecking=accept-new "$U@$HOST" "bash -c \"\$(echo $B64 | base64 -d)\""
  echo "=== ssh exit: $? ==="
} 2>&1 | tee "$LOG"

grep -q '^=== ssh exit: 0 ===$' "$LOG" || fail "Deploy lỗi, xem log ở trên. Code cũ đã sao lưu trên server (~/apppulse-backup-*.tgz)."

# 5. The site answers from here, on the new code.
echo "• Kiểm tra web..."
CODE="$(curl -s -m 10 -o /dev/null -w '%{http_code}' "http://$HOST:$PORT/api/me" || true)"
[ "$CODE" = "200" ] || fail "Web trả mã $CODE. Xem log: journalctl --user -u $SERVICE -n 50 trên server."
echo
echo "✔ Đã deploy $SHA lên http://$HOST:$PORT/ (Ctrl+F5 trên trình duyệt để tải giao diện mới)."
echo "  Quay lại bản trước: trên server, cd $APP && tar -xzf <file sao lưu> && systemctl --user restart $SERVICE"
pause
