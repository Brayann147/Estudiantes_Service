const crypto = require('crypto');

/**
 * Datalake · paso 1: una línea JSON por petición en la salida estándar.
 *
 * - trace_id: el que reenvía el Gateway en "x-trace-id" (paso 2); si no llega, se crea uno.
 * - user_id / role: la identidad que el Gateway ya validó (X-User-Name / X-User-Role).
 * - error_type: el código de negocio de la respuesta de error (lo deja errorHandler en res.locals).
 * - request_body: el cuerpo JSON tal cual; el recolector lo limpia con redaction_policy.json.
 *   Las fotos (multipart) no se registran: quedan marcadas como "<no-json>".
 *
 * En AWS la salida estándar va a CloudWatch Logs, de donde la toma el recolector.
 * El log NUNCA debe romper la petición.
 */
const VALIDO = /^[A-Za-z0-9-]{8,64}$/;
const EXCLUIDAS = ['/health', '/api-docs'];

function requestLog(service, write = (line) => process.stdout.write(`${line}\n`)) {
  return (req, res, next) => {
    const recibido = req.headers['x-trace-id'];
    req.traceId =
      recibido && VALIDO.test(recibido) ? recibido : crypto.randomBytes(8).toString('hex');
    res.setHeader('x-trace-id', req.traceId);

    if (
      EXCLUIDAS.some(
        (p) => req.path === p || req.path.startsWith(`${p}/`) || req.path.startsWith(`${p}.`),
      )
    ) {
      return next();
    }

    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      try {
        const ct = req.headers['content-type'] || '';
        const [path, query] = req.originalUrl.split('?');
        let body = null;
        if (ct.includes('json')) body = req.body ?? null;
        else if (ct) body = '<no-json>';
        write(
          JSON.stringify({
            ts: new Date().toISOString(),
            service,
            instance: process.env.HOSTNAME || 'local',
            trace_id: req.traceId,
            method: req.method,
            path,
            query: query || null,
            status: res.statusCode,
            latency_ms: Number((process.hrtime.bigint() - t0) / 1000000n),
            user_id: req.headers['x-user-name'] || null,
            role: req.headers['x-user-role'] || null,
            idempotency_key: req.headers['idempotency-key'] || null,
            error_type: res.locals.errorType || null,
            request_body: body,
          }),
        );
      } catch {
        // el log nunca debe romper la petición
      }
    });
    return next();
  };
}

module.exports = requestLog;
