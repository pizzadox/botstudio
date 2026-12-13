import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession, hashPassword, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { inc } from '@/lib/metrics';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const name = String(body.name ?? '').trim() || null;

    // IMP-BE21-04: не больше 5 регистраций с одного ip за 15 минут
    // IMP-34-BE-02: без TRUST_PROXY ip = 'unknown' для всех — общий бакет получает
    // потолок 10, чтобы один глобальный бакет не запирал регистрацию для всех
    const ip = clientIp(req);
    const regLimit = ip === 'unknown' ? 10 : 5;
    if (!rateLimit(`reg:${ip}`, regLimit, 15 * 60_000)) {
      inc('rateLimited');
      return NextResponse.json(
        { error: 'Слишком много попыток, попробуйте позже' },
        { status: 429 }
      );
    }

    if (username.length < 3) {
      return NextResponse.json({ error: 'Логин должен быть не короче 3 символов' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: 'Пароль должен быть не короче 6 символов' }, { status: 400 });
    }
    if (!/^[a-z0-9_.-]+$/.test(username)) {
      return NextResponse.json(
        { error: 'Логин может содержать только латиницу, цифры и символы _ . -' },
        { status: 400 }
      );
    }

    const exists = await db.user.findUnique({ where: { username } });
    if (exists) {
      return NextResponse.json({ error: 'Этот логин уже занят' }, { status: 409 });
    }

    try {
      const user = await db.user.create({
        data: { username, password: await hashPassword(password), name },
      });

      const session = await createSession(user.id);
      const res = NextResponse.json({
        user: { id: user.id, username: user.username, name: user.name },
        token: session.id,
      });
      res.cookies.set(SESSION_COOKIE, session.id, sessionCookieOptions(session.expiresAt));
      return res;
    } catch (e) {
      // IMP-BE21-07: гонка unique-констрейнта на username → 409 вместо 500
      if (e && typeof e === 'object' && 'code' in e && (e as { code?: string }).code === 'P2002') {
        return NextResponse.json({ error: 'Логин занят' }, { status: 409 });
      }
      throw e;
    }
  } catch (err) {
    console.error('[auth/register]', err);
    return NextResponse.json({ error: 'Не удалось создать аккаунт' }, { status: 500 });
  }
}
