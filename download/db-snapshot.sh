#!/bin/bash
# Снимок БД: в git-трекаемый db/snapshots/ (уходит на GitHub при push)
# и в /tmp/my-project/db/ (переживает сброс песочницы).
# Запускать после важных изменений данных: bash download/db-snapshot.sh
#
# IMP-34-SEC (BE-34-01): репозиторий ПУБЛИЧНЫЙ — из git-копии снапшота удаляются
# сессионные токены (Session). Живая БД и /tmp-копия не затрагиваются.
cd /home/z/my-project
TS=$(date +%Y-%m-%d-%H%M)
mkdir -p db/snapshots
cp db/custom.db "db/snapshots/snapshot-$TS.db"
bun -e "const {Database}=require('bun:sqlite'); const db=new Database('db/snapshots/snapshot-$TS.db'); try { const r=db.query('DELETE FROM Session').run(); console.log('sessions stripped:', r.changes); } finally { db.close(); }"
mkdir -p /tmp/my-project/db
cp db/custom.db "/tmp/my-project/db/custom.db.snapshot-$TS"
ls -lh "db/snapshots/snapshot-$TS.db"
