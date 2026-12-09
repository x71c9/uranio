/**
 *
 * Unit tests for `SQL` and `SQLStatement` (src/sql/template.ts)
 *
 */

import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {SQL, SQLStatement} from '../../../src/sql/template';

describe('SQL tagged template', () => {
  it('keeps the literal parts and collects the values', () => {
    const name = 'Ada';
    const age = 36;
    const statement = SQL`SELECT * FROM t WHERE name = ${name} AND age = ${age}`;
    assert.deepStrictEqual(statement.mysql(), {
      sql: 'SELECT * FROM t WHERE name = ? AND age = ?',
      values: ['Ada', 36],
    });
  });

  it('never puts a value in the SQL text', () => {
    const hostile = "x'; DROP TABLE t; --";
    const {sql, values} = SQL`SELECT * FROM t WHERE name = ${hostile}`.mysql();
    assert.equal(sql, 'SELECT * FROM t WHERE name = ?');
    assert.deepStrictEqual(values, [hostile]);
  });

  it('builds a statement without values', () => {
    assert.deepStrictEqual(SQL`SELECT 1`.mysql(), {
      sql: 'SELECT 1',
      values: [],
    });
  });
});

describe('SQLStatement', () => {
  it('numbers the placeholders for PostgreSQL', () => {
    const statement = SQL`a = ${1} AND b = ${2} AND c = ${3}`;
    assert.deepStrictEqual(statement.postgres(), {
      sql: 'a = $1 AND b = $2 AND c = $3',
      values: [1, 2, 3],
    });
  });

  it('appends a string to the last literal part', () => {
    const statement = SQL`a = ${1}`.append(' ORDER BY a');
    assert.deepStrictEqual(statement.mysql(), {
      sql: 'a = ? ORDER BY a',
      values: [1],
    });
  });

  it('appends a statement, merging the literal parts and the values', () => {
    const statement = SQL`a = ${1}`.append(' AND ').append(SQL`b = ${2}`);
    assert.deepStrictEqual(statement.mysql(), {
      sql: 'a = ? AND b = ?',
      values: [1, 2],
    });
    assert.deepStrictEqual(statement.postgres(), {
      sql: 'a = $1 AND b = $2',
      values: [1, 2],
    });
  });

  it('returns itself from append, so calls can be chained', () => {
    const statement = new SQLStatement(['x'], []);
    assert.equal(statement.append('y'), statement);
  });

  it('exposes the values and their count', () => {
    const statement = SQL`a = ${'x'} AND b = ${null}`;
    assert.deepStrictEqual(statement.getValues(), ['x', null]);
    assert.equal(statement.paramCount, 2);
  });
});
