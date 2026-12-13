/**
 * set-admin — вход admin/admin на тестовом аккаунте (запрос пользователя, 34-INT-2).
 *
 * Что делает:
 *   1. Ищет пользователя с username 'admin' — если есть, только сбрасывает пароль.
 *   2. Иначе переименовывает тестовый 'demo' (Демо-аккаунт) в 'admin' — данные
 *      (бот, каналы, диалоги) сохраняются, т.к. сессии/связи идут по userId.
 *   3. Пароль = 'admin', хеш тем же алгоритмом, что src/lib/auth.ts
 *      (scrypt, 64 байта, salt 16 байт hex, формат 'salt:hash').
 *
 * Запуск: bun .zscripts/set-admin.ts
 * После смены создать свежий снапшот (download/db-snapshot.sh), иначе после
 * вайпа платформы db-empty-guard вернёт старый login из снапшота.
 */
import crypto from 'node:crypto';
import { Database } from 'bun:sqlite';

const { scrypt: _scrypt } = crypto;
const scryptAsync = (password: string, salt: string, keylen: number) =>
  new Promise<Buffer>((resolve, reject) => {
    _scrypt(password, salt, keylen, (err, key) => (err ? reject(err) : resolve(key)));
  });

const ADMIN = 'admin';
const PASSWORD = 'admin';

const salt = crypto.randomBytes(16).toString('hex');
const finalHash = `${salt}:${(await scryptAsync(PASSWORD, salt, 64)).toString('hex')}`;

const db = new Database('db/custom.db');
try {
  const admin = db.query('SELECT id, username FROM User WHERE username = ?').get(ADMIN) as
    | { id: string; username: string }
    | null;
  const demo = db.query("SELECT id, username FROM User WHERE username = 'demo'").get() as
    | { id: string; username: string }
    | null;

  if (admin) {
    db.query('UPDATE User SET password = ? WHERE id = ?').run(finalHash, admin.id);
    console.log(`пароль пользователя «${admin.username}» (id ${admin.id}) сброшен на admin`);
  } else if (demo) {
    db.query('UPDATE User SET username = ?, password = ? WHERE id = ?').run(
      ADMIN,
      finalHash,
      demo.id
    );
    console.log(`demo (id ${demo.id}) переименован в admin, пароль admin — данные сохранены`);
  } else {
    const id = crypto.randomUUID();
    db.query('INSERT INTO User (id, username, password, name) VALUES (?, ?, ?, ?)').run(
      id,
      ADMIN,
      finalHash,
      'Администратор'
    );
    console.log(`создан новый пользователь admin (id ${id}), пароль admin`);
  }

  // гасим активные сессии переименованного пользователя (токены в браузере протухнут — перелогин)
  const target = db.query('SELECT id FROM User WHERE username = ?').get(ADMIN) as { id: string };
  const r = db.query('DELETE FROM Session WHERE userId = ?').run(target.id);
  if (r.changes > 0) console.log(`сессий сброшено: ${r.changes} (нужно перелогиниться)`);
} finally {
  db.close();
}
