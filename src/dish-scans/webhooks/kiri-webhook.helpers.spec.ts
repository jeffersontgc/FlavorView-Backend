import { secretsMatch } from '../../utils/secrets.js';
import { readKiriJobId } from './kiri-webhook.helpers.js';

const SECRET = 'a'.repeat(40);

describe('secretsMatch', () => {
  it('matches the exact secret only', () => {
    expect(secretsMatch(SECRET, SECRET)).toBe(true);
    expect(secretsMatch(`${SECRET}x`, SECRET)).toBe(false);
    expect(secretsMatch(SECRET.slice(1), SECRET)).toBe(false);
    expect(secretsMatch('', SECRET)).toBe(false);
  });

  it('never matches when no secret is configured', () => {
    expect(secretsMatch('', '')).toBe(false);
  });
});

describe('readKiriJobId', () => {
  it('reads the trimmed serialize of the notification', () => {
    expect(readKiriJobId({ serialize: ' abc123 ', status: 2 })).toBe('abc123');
  });

  it.each([
    ['no body', null],
    ['no serialize', { status: 2 }],
    ['a blank serialize', { serialize: '   ' }],
    ['a numeric serialize', { serialize: 42 }],
    ['an array body', ['abc']],
  ])('answers null for %s', (_case, body) => {
    expect(readKiriJobId(body)).toBeNull();
  });
});
