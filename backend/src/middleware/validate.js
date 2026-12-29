import ApiError from '../utils/ApiError.js';

/**
 * Validates and replaces request body/params/query with parsed Zod output.
 * Express 5 exposes req.query as a getter, so the parsed query lives on req.valid.query.
 */
export function validate(schemas) {
  return function validateRequest(req, _res, next) {
    const valid = {};
    for (const source of ['params', 'query', 'body']) {
      const schema = schemas[source];
      if (!schema) {
        valid[source] = source === 'body' ? req.body : source === 'params' ? req.params : req.query;
        continue;
      }
      const result = schema.safeParse(req[source] ?? {});
      if (!result.success) {
        const issues = result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        const first = issues[0];
        return next(
          ApiError.badRequest(first ? `${first.path ? `${first.path}: ` : ''}${first.message}` : 'Validation failed', 'VALIDATION_ERROR', issues),
        );
      }
      valid[source] = result.data;
      if (source === 'body') req.body = result.data;
      if (source === 'params') req.params = result.data;
    }
    req.valid = valid;
    return next();
  };
}

export default validate;
