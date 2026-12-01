/**
 * Part 9: a lint rule against SQL injection. A query's text must be fixed: values go in as
 * $1, $2 parameters, never pasted into the string. The rule flags `db.query(...)` (and
 * client.query, pool.query...) whose SQL is a template literal with `${...}` in it, or a
 * string built with +.
 *
 * Pasting in a constant is safe and sometimes useful (a shared SELECT list, a fixed list of
 * table names), so an interpolated name in SCREAMING_CASE, or a member, call or sum built
 * only from those and literals (TABLES.join(', '), LIMIT + 1), is allowed: constants can't
 * come from a request.
 */

const isConstantName = (name) => /^[A-Z][A-Z0-9_]*$/.test(name);

/** Whether an interpolated expression is built only from constants. */
function isConstant(node) {
  switch (node.type) {
    case 'Literal':
      return true;
    case 'Identifier':
      return isConstantName(node.name);
    case 'MemberExpression':
      return isConstant(node.object);
    case 'BinaryExpression':
      return isConstant(node.left) && isConstant(node.right);
    case 'CallExpression':
      // TABLES.join(', ') or a fixed SQL fragment like TRADE_COUNT('o.user_id').
      return isConstant(node.callee) && node.arguments.every(isConstant);
    case 'TemplateLiteral':
      return node.expressions.every(isConstant);
    default:
      return false;
  }
}

/** @type {import('eslint').Rule.RuleModule} */
export const noSqlInterpolation = {
  meta: {
    type: 'problem',
    docs: { description: 'Query text must not have values pasted into it; use $1 parameters' },
    messages: {
      interpolated:
        'Don’t paste values into SQL: pass them as $1, $2 parameters (only SCREAMING_CASE constants may be pasted in).',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.property.name !== 'query') return;
        const sql = node.arguments[0];
        if (!sql) return;
        const pasted =
          (sql.type === 'TemplateLiteral' || sql.type === 'BinaryExpression') && !isConstant(sql);
        if (pasted) context.report({ node: sql, messageId: 'interpolated' });
      },
    };
  },
};

export default { rules: { 'no-sql-interpolation': noSqlInterpolation } };
