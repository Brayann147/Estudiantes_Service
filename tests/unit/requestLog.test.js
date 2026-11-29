const express = require('express');
const request = require('supertest');
const requestLog = require('../../src/middlewares/requestLog');

/** App mínima con el middleware y una ruta que responde con error de negocio. */
function appCon(lineas) {
  const app = express();
  app.use(requestLog('estudiantes', (l) => lineas.push(JSON.parse(l))));
  app.use(express.json());
  app.post('/api/estudiantes', (req, res) => res.status(201).json({ id: 1 }));
  app.get('/api/estudiantes/:id', (req, res) => {
    res.locals.errorType = 'STUDENT_NOT_FOUND';
    res.status(404).json({ error: { code: 'STUDENT_NOT_FOUND' } });
  });
  app.put('/api/estudiantes/:id/foto', (req, res) => res.status(200).json({}));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  return app;
}

describe('middlewares/requestLog (datalake)', () => {
  it('usa el x-trace-id del Gateway, lo devuelve y registra todos los campos', async () => {
    const lineas = [];
    const res = await request(appCon(lineas))
      .post('/api/estudiantes?origen=prueba')
      .set('x-trace-id', 'abcd1234abcd1234')
      .set('x-user-name', 'admin')
      .set('x-user-role', 'ADMIN')
      .set('Idempotency-Key', 'k-1')
      .send({ firstName: 'Ana' });

    expect(res.headers['x-trace-id']).toBe('abcd1234abcd1234');
    expect(lineas).toHaveLength(1);
    const l = lineas[0];
    expect(Object.keys(l)).toEqual([
      'ts',
      'service',
      'instance',
      'trace_id',
      'method',
      'path',
      'query',
      'status',
      'latency_ms',
      'user_id',
      'role',
      'idempotency_key',
      'error_type',
      'request_body',
    ]);
    expect(l).toMatchObject({
      service: 'estudiantes',
      trace_id: 'abcd1234abcd1234',
      method: 'POST',
      path: '/api/estudiantes',
      query: 'origen=prueba',
      status: 201,
      user_id: 'admin',
      role: 'ADMIN',
      idempotency_key: 'k-1',
      error_type: null,
      request_body: { firstName: 'Ana' },
    });
    expect(l.ts).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it('crea un trace_id si no llega y registra el error de negocio', async () => {
    const lineas = [];
    const res = await request(appCon(lineas)).get('/api/estudiantes/99');
    expect(res.headers['x-trace-id']).toMatch(/^[0-9a-f]{16}$/);
    expect(lineas[0]).toMatchObject({
      status: 404,
      error_type: 'STUDENT_NOT_FOUND',
      request_body: null,
    });
    expect(lineas[0].trace_id).toBe(res.headers['x-trace-id']);
  });

  it('no guarda el contenido de una foto (multipart)', async () => {
    const lineas = [];
    await request(appCon(lineas))
      .put('/api/estudiantes/1/foto')
      .attach('file', Buffer.from([0xff, 0xd8, 0xff]), 'foto.jpg');
    expect(lineas[0].request_body).toBe('<no-json>');
  });

  it('no registra el health check', async () => {
    const lineas = [];
    await request(appCon(lineas)).get('/health');
    expect(lineas).toHaveLength(0);
  });
});
