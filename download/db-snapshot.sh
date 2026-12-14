#!/bin/bash
# Снимок БД: в git-трекаемый db/snapshots/ (уходит на GitHub при push)
# и в /tmp/my-project/db/ (переживает сброс песочницы).
# Запускать после важных изменений данных: bash download/db-snapshot.sh
#
# ИНЦИДЕНТ 14.12: снапшот делался простым cp db/custom.db, а свежие записи
# (переименование demo→admin) ещё лежали в custom.db-wal — копия содержала
# СТАРЫЕ данные, и db-empty-guard после вайпа платформы вернул старый логин.
# Фикс: перед копированием PRAGMA wal_checkpoint(TRUNCATE) вливает WAL в
# основной файл (безопасно при живом сервере в WAL-режиме).
#
# IMP-34-SEC (BE-34-01): репозиторий ПУБЛИЧНЫЙ — из git-копии снапшота удаляются
# сессионные токены (Session). Живая БД и /tmp-копия не затрагиваются.
cd /home/z/my-project
TS=$(date +%Y-%m-%d-%H%M)
mkdir -p db/snapshots
bun -e "const {Database}=require('bun:sqlite'); const db=new Database('db/custom.db'); try { const r=db.query('PRAGMA wal_checkpoint(TRUNCATE)').get(); console.log('wal checkpoint:', JSON.stringify(r)); } finally { db.close(); }"
cp db/custom.db "db/snapshots/snapshot-$TS.db"
bun -e "const {Database}=require('bun:sqlite'); const db=new Database('db/snapshots/snapshot-$TS.db'); try { const r=db.query('DELETE FROM Session').run(); console.log('sessions stripped:', r.changes); } finally { db.close(); }"
mkdir -p /tmp/my-project/db
cp db/custom.db "/tmp/my-project/db/custom.db.snapshot-$TS"
# контроль: в снапшоте должны быть живые пользователи
USERS=$(bun -e "const {Database}=require('bun:sqlite'); const db=new Database('db/snapshots/snapshot-$TS.db', {readonly:true}); try { console.log(db.query('SELECT COUNT(*) c FROM User').get().c); } finally { db.close(); }")
echo "users in snapshot: $USERS"
if [ "$USERS" -eq 0 ]; then echo 'ОШИБКА: снапшот пуст — удалить его и разбираться!'; exit 1; fi
ls -lh "db/snapshots/snapshot-$TS.db"
