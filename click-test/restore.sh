pkill -f "tsx src/main.ts"; sleep 2
psql -q postgres://thenet_owner:devowner@localhost/postgres -c "drop database if exists thenet_dev with (force)" -c "create database thenet_dev template thenet_seed owner thenet_owner" -c "grant connect on database thenet_dev to thenet_app"
cd /home/user/the-net/apps/api && (set -a; . ../../.env; set +a; nohup pnpm exec tsx src/main.ts > /tmp/audit/api.log 2>&1 &)
sleep 8; node /tmp/auditbin/tokens.mjs >/dev/null 2>&1; curl -s localhost:4000/health
