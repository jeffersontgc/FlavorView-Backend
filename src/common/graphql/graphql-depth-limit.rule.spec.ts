import { buildSchema, parse, validate } from 'graphql';
import { createDepthLimitRule } from './graphql-depth-limit.rule.js';

const schema = buildSchema(`
  type Node { name: String child: Node }
  type Query { node: Node }
`);

const validateDepth = (query: string, maxDepth: number) =>
  validate(schema, parse(query), [createDepthLimitRule(maxDepth)]);

describe('createDepthLimitRule', () => {
  it('accepts an operation at the maximum depth', () => {
    expect(validateDepth('{ node { child { name } } }', 3)).toHaveLength(0);
  });

  it('rejects an operation deeper than the maximum', () => {
    const errors = validateDepth('{ node { child { child { name } } } }', 3);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe('Operation depth 4 exceeds the maximum of 3.');
    expect(errors[0].extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('counts the depth of named and inline fragments', () => {
    const query = `
      { node { ...Deep } }
      fragment Deep on Node { child { ... on Node { child { name } } } }
    `;
    expect(validateDepth(query, 3)).toHaveLength(1);
    expect(validateDepth(query, 4)).toHaveLength(0);
  });
});
