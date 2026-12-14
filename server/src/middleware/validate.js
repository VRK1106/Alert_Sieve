import { AppError } from '../utils/AppError.js';
import { formatIssues } from '../validation/alertmanager.js';

// validate(schema, 'body' | 'query' | 'params') checks the request part against a
// zod schema, puts the cleaned value on req.valid[part], or replies 400 with field errors.
export function validate(schema, part = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      return next(new AppError(400, `Invalid request ${part}`, formatIssues(result.error)));
    }
    req.valid = { ...(req.valid || {}), [part]: result.data };
    return next();
  };
}
