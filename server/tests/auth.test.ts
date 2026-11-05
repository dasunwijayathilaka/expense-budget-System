import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../db/pool';
import { app, createSession, createUser, login, nextId, req } from './helpers';

describe('authentication', () => {
  it('logs in with valid credentials and sets an httpOnly session cookie', async () => {
    const user = await createUser('employee', 'auth');
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe('employee');
    expect(res.body.data).not.toHaveProperty('password_hash');
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects bad credentials and unknown accounts with an identical 401', async () => {
    const user = await createUser('manager', 'auth2');
    const wrongPass = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: 'nope12345' });
    const unknown = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: `ghost-${nextId()}@budget.test.local`, password: 'nope12345' });
    expect(wrongPass.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPass.body.error.message).toBe(unknown.body.error.message);
  });

  it('validates the login payload', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: 'nope', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  it('supports logout which revokes the session', async () => {
    const { cookie } = await createSession('employee', 'logout');
    expect((await req(cookie).get('/api/auth/me')).status).toBe(200);
    expect((await req(cookie).post('/api/auth/logout')).status).toBe(200);
    expect((await req(cookie).get('/api/auth/me')).status).toBe(401);
  });

  it('treats expired sessions as unauthenticated', async () => {
    const { cookie, user } = await createSession('employee', 'exp');
    await query("UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [user.id]);
    expect((await req(cookie).get('/api/auth/me')).status).toBe(401);
  });

  it('requires the CSRF header on mutations', async () => {
    const { cookie } = await createSession('admin', 'csrf');
    const res = await request(app).post('/api/categories').set('Cookie', cookie).send({ name: 'No header here' });
    expect(res.status).toBe(403);
  });

  it('rejects unauthenticated access to protected routes', async () => {
    for (const path of ['/api/expenses', '/api/categories', '/api/budgets', '/api/dashboard', '/api/auth/me']) {
      const res = await request(app).get(path).set('X-Requested-With', 'XMLHttpRequest');
      expect(res.status, path).toBe(401);
    }
  });

  it('login helper signs users in (used by other suites)', async () => {
    const user = await createUser('employee', 'helper');
    const cookie = await login(user);
    expect((await req(cookie).get('/api/auth/me')).status).toBe(200);
  });
});
