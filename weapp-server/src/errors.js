// 统一错误码、业务异常与响应格式
const CODE = {
  SUCCESS: 0,
  PARAM_INVALID: 10001,
  UNAUTHORIZED: 10002,
  FORBIDDEN: 10003,
  NOT_FOUND: 10004,
  CONFLICT: 10009,
  RATE_LIMITED: 10010,
  IDEMPOTENCY_CONFLICT: 10011,
  PAYMENT_REQUIRED: 10012,
  INTERNAL: 10500
};

class AppError extends Error {
  constructor(message, status = 400, code = CODE.PARAM_INVALID, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const bad = (msg, details) => new AppError(msg, 400, CODE.PARAM_INVALID, details);
const unauthorized = (msg = '登录已过期，请重新登录') => new AppError(msg, 401, CODE.UNAUTHORIZED);
const forbidden = (msg = '无权限执行此操作') => new AppError(msg, 403, CODE.FORBIDDEN);
const notFound = (msg = '资源不存在') => new AppError(msg, 404, CODE.NOT_FOUND);
const conflict = (msg) => new AppError(msg, 409, CODE.CONFLICT);
const requirePayment = (msg = '余额不足，请先充值') => new AppError(msg, 402, CODE.PAYMENT_REQUIRED);

function send(res, status, payload, requestId) {
  const body = JSON.stringify(Object.assign({ requestId }, payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Request-Id': requestId || ''
  });
  res.end(body);
}

function ok(res, data, requestId, extra) {
  send(res, 200, Object.assign({ code: CODE.SUCCESS, message: 'ok', data }, extra || {}), requestId);
}

function fail(res, err, requestId) {
  const e = err instanceof AppError
    ? err
    : new AppError(err && err.message ? err.message : '服务器内部错误', 500, CODE.INTERNAL);
  if (!(err instanceof AppError)) console.error('[UNHANDLED]', err);
  send(res, e.status, {
    code: e.code,
    message: e.message,
    ...(e.details ? { details: e.details } : {})
  }, requestId);
}

module.exports = { CODE, AppError, bad, unauthorized, forbidden, notFound, conflict, requirePayment, send, ok, fail };
