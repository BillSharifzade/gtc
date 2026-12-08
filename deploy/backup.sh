#!/usr/bin/env bash
# Backs up the database and uploaded media into ./backups (run on the server, from the repository root).
# Example cron line, every night at 03:15:
#   15 3 * * * cd /opt/gtc-site && ./deploy/backup.sh >> backups/backup.log 2>&1
set -euo pipefail

compose="docker compose -f compose.prod.yaml"
stamp=$(date +%Y-%m-%d_%H%M)
mkdir -p backups

$compose exec -T db pg_dump -U gtc -d gtc --format=custom > "backups/db_$stamp.dump"
$compose exec -T api tar -C /data -czf - media > "backups/media_$stamp.tar.gz"

# Keep two weeks of backups
find backups -name 'db_*.dump' -mtime +14 -delete
find backups -name 'media_*.tar.gz' -mtime +14 -delete
echo "$(date -Is) backup done: db_$stamp.dump, media_$stamp.tar.gz"
