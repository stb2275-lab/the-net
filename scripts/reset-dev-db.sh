#!/usr/bin/env bash
# Development and test only. Drops and recreates a local database, then applies every migration.
# ADMIN_DATABASE_URL must point at a role allowed to create databases.
set -euo pipefail
DB="${1:-thenet_dev}"
case "$DB" in thenet_dev|thenet_test|thenet_load) ;; *) echo "Refusing to reset $DB"; exit 1;; esac
psql "${ADMIN_DATABASE_URL:-postgres:///postgres}" -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB with (force)" -c "create database $DB owner thenet_owner" -c "grant connect on database $DB to thenet_app"
DATABASE_URL_OWNER="postgres://thenet_owner:${OWNER_PW:-devowner}@localhost/$DB" node --import tsx "$(dirname "$0")/../packages/db/src/cli.ts" up
