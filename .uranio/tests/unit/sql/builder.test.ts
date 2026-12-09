/**
 *
 * Unit tests for the SQL query builder (src/sql/builder.ts)
 *
 * The expected SQL is the MySQL form (`?` placeholders, backtick
 * identifiers); the PostgreSQL client turns placeholders into `$n` and
 * backticks into double quotes.
 *
 * Tests marked `todo` describe the expected behavior where the builder
 * produces wrong or unsafe SQL today: they are reported but do not fail the
 * run. Remove the `todo` option when the builder is fixed.
 *
 */

import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {build} from '../../../src/sql/index';

type Row = {
  _id?: string;
  id: number;
  name: string;
  age: number;
  active: boolean;
  created: Date;
  tags: string[];
};

function mysql(statement: {mysql(): {sql: string; values: any[]}}) {
  return statement.mysql();
}

function where(clause: Record<string, unknown>) {
  return mysql(build.select<Row>({table: 't', where: clause as any}));
}

describe('select', () => {
  it('selects every column of the table', () => {
    assert.deepStrictEqual(mysql(build.select<Row>({table: 'users'})), {
      sql: 'SELECT * FROM `users`',
      values: [],
    });
  });

  it('selects the given projection', () => {
    const statement = build.select<Row>({
      table: 'users',
      projection: ['id', 'COUNT(*) as count'],
    });
    assert.equal(
      mysql(statement).sql,
      'SELECT id, COUNT(*) as count FROM `users`',
    );
  });

  it('ignores an empty where object', () => {
    assert.deepStrictEqual(where({}), {sql: 'SELECT * FROM `t`', values: []});
  });

  it('combines where, order and limit in this order', () => {
    const statement = build.select<Row>({
      table: 't',
      where: {age: {$gte: 18}},
      order: {name: 'asc'},
      limit: '10',
    });
    assert.deepStrictEqual(mysql(statement), {
      sql: 'SELECT * FROM `t` WHERE `age` >= ? ORDER BY `name` ASC LIMIT 10',
      values: [18],
    });
  });

  it('produces numbered placeholders for PostgreSQL', () => {
    const statement = build.select<Row>({
      table: 't',
      where: {name: 'Ada', age: {$gt: 30}},
    });
    assert.deepStrictEqual(statement.postgres(), {
      sql: 'SELECT * FROM `t` WHERE `name` = $1 AND `age` > $2',
      values: ['Ada', 30],
    });
  });
});

describe('where: equality', () => {
  it('compares a column with a value through a placeholder', () => {
    assert.deepStrictEqual(where({name: 'Ada'}), {
      sql: 'SELECT * FROM `t` WHERE `name` = ?',
      values: ['Ada'],
    });
  });

  it('joins several columns with AND', () => {
    assert.deepStrictEqual(where({name: 'Ada', age: 36, active: true}), {
      sql: 'SELECT * FROM `t` WHERE `name` = ? AND `age` = ? AND `active` = ?',
      values: ['Ada', 36, true],
    });
  });

  it('passes a Date as a value, not as an operator object', () => {
    const created = new Date('2026-01-02T03:04:05Z');
    assert.deepStrictEqual(where({created}), {
      sql: 'SELECT * FROM `t` WHERE `created` = ?',
      values: [created],
    });
  });

  it('keeps hostile values out of the SQL text', () => {
    const hostile = "' OR 1=1 --";
    assert.deepStrictEqual(where({name: hostile}), {
      sql: 'SELECT * FROM `t` WHERE `name` = ?',
      values: [hostile],
    });
  });

  it(
    'compares with null through IS NULL',
    () => {
      assert.deepStrictEqual(where({name: null}), {
        sql: 'SELECT * FROM `t` WHERE `name` IS NULL',
        values: [],
      });
    },
  );

  it(
    'rejects a column name that would break out of the backticks',
    () => {
      assert.throws(() => where({'name` = 1 OR 1=1 -- ': 'x'}));
    },
  );
});

describe('where: filter operators', () => {
  const cases: [string, string][] = [
    ['$eq', '='],
    ['$gt', '>'],
    ['$gte', '>='],
    ['$lt', '<'],
    ['$lte', '<='],
    ['$ne', '<>'],
  ];
  for (const [operator, symbol] of cases) {
    it(`${operator} becomes ${symbol}`, () => {
      assert.deepStrictEqual(where({age: {[operator]: 18}}), {
        sql: `SELECT * FROM \`t\` WHERE \`age\` ${symbol} ?`,
        values: [18],
      });
    });
  }

  it('joins several operators on the same column with AND', () => {
    assert.deepStrictEqual(where({age: {$gte: 18, $lt: 65}}), {
      sql: 'SELECT * FROM `t` WHERE `age` >= ? AND `age` < ?',
      values: [18, 65],
    });
  });

  it('$in lists one placeholder per value', () => {
    assert.deepStrictEqual(where({id: {$in: [1, 2, 3]}}), {
      sql: 'SELECT * FROM `t` WHERE `id` IN (?, ?, ?)',
      values: [1, 2, 3],
    });
  });

  it('$nin lists one placeholder per value', () => {
    assert.deepStrictEqual(where({id: {$nin: [4, 5]}}), {
      sql: 'SELECT * FROM `t` WHERE `id` NOT IN (?, ?)',
      values: [4, 5],
    });
  });

  it(
    '$in with an empty array matches no row',
    () => {
      assert.deepStrictEqual(where({id: {$in: []}}), {
        sql: 'SELECT * FROM `t` WHERE 1 = 0',
        values: [],
      });
    },
  );

  it('$exists true becomes IS NOT NULL', () => {
    assert.deepStrictEqual(where({name: {$exists: true}}), {
      sql: 'SELECT * FROM `t` WHERE `name` IS NOT NULL',
      values: [],
    });
  });

  it('$exists false becomes IS NULL', () => {
    assert.deepStrictEqual(where({name: {$exists: false}}), {
      sql: 'SELECT * FROM `t` WHERE `name` IS NULL',
      values: [],
    });
  });

  it(
    '$not negates the inner condition',
    () => {
      assert.deepStrictEqual(where({age: {$not: {$eq: 18}}}), {
        sql: 'SELECT * FROM `t` WHERE NOT (`age` = ?)',
        values: [18],
      });
    },
  );

  it('throws on an unknown operator', () => {
    assert.throws(
      () => where({age: {$foo: 1}}),
      /Invalid filter operator: \$foo/,
    );
  });

  it('throws on an empty operator object', () => {
    assert.throws(
      () => where({age: {}}),
      /Cannot compare to empty object value/,
    );
  });
});

describe('where: RegExp', () => {
  it('uses REGEXP with the pattern as a value, case-sensitive on MySQL too', () => {
    // (?-i) overrides the case-insensitive _ci collation, as ~ in PostgreSQL
    assert.deepStrictEqual(where({name: /^Ad/}), {
      sql: 'SELECT * FROM `t` WHERE `name` REGEXP ?',
      values: ['(?-i)^Ad'],
    });
  });

  it(
    'keeps the case-insensitive flag',
    () => {
      // MySQL 8 (ICU) accepts the inline flag (?i)
      assert.deepStrictEqual(where({name: /^ad/i}), {
        sql: 'SELECT * FROM `t` WHERE `name` REGEXP ?',
        values: ['(?i)^ad'],
      });
    },
  );

  it(
    'uses the PostgreSQL operator for PostgreSQL',
    () => {
      const statement = build.select<Row>({table: 't', where: {name: /^Ad/}});
      assert.deepStrictEqual(statement.postgres(), {
        sql: 'SELECT * FROM `t` WHERE `name` ~ $1',
        values: ['^Ad'],
      });
      const ci = build.select<Row>({table: 't', where: {name: /^ad/i}});
      assert.deepStrictEqual(ci.postgres(), {
        sql: 'SELECT * FROM `t` WHERE `name` ~* $1',
        values: ['^ad'],
      });
    },
  );
});

describe('where: root operators', () => {
  it('$and wraps the clauses in parentheses joined by AND', () => {
    assert.deepStrictEqual(where({$and: [{name: 'Ada'}, {age: {$gt: 30}}]}), {
      sql: 'SELECT * FROM `t` WHERE (`name` = ? AND `age` > ?)',
      values: ['Ada', 30],
    });
  });

  it('$or wraps the clauses in parentheses joined by OR', () => {
    assert.deepStrictEqual(where({$or: [{name: 'Ada'}, {name: 'Alan'}]}), {
      sql: 'SELECT * FROM `t` WHERE (`name` = ? OR `name` = ?)',
      values: ['Ada', 'Alan'],
    });
  });

  it('nests root operators and keeps the values in order', () => {
    const clause = {
      active: true,
      $or: [{name: 'Ada'}, {$and: [{age: {$gte: 18}}, {age: {$lt: 30}}]}],
    };
    assert.deepStrictEqual(where(clause), {
      sql: 'SELECT * FROM `t` WHERE `active` = ? AND (`name` = ? OR (`age` >= ? AND `age` < ?))',
      values: [true, 'Ada', 18, 30],
    });
  });

  it(
    '$nor negates the OR of the clauses',
    () => {
      assert.deepStrictEqual(where({$nor: [{name: 'Ada'}, {name: 'Alan'}]}), {
        sql: 'SELECT * FROM `t` WHERE NOT (`name` = ? OR `name` = ?)',
        values: ['Ada', 'Alan'],
      });
    },
  );

  it('throws when a root operator is not an array', () => {
    assert.throws(
      () => where({$or: {name: 'Ada'}}),
      /Root operator '\$or' must have an Array as value/,
    );
  });
});

describe('order', () => {
  it('orders by several columns, direction in upper case', () => {
    const statement = build.select<Row>({
      table: 't',
      order: {name: 'asc', age: 'desc'},
    });
    assert.equal(
      mysql(statement).sql,
      'SELECT * FROM `t` ORDER BY `name` ASC, `age` DESC',
    );
  });

  it('accepts the direction in any case', () => {
    const statement = build.select<Row>({
      table: 't',
      order: {name: 'DESC' as any},
    });
    assert.equal(
      mysql(statement).sql,
      'SELECT * FROM `t` ORDER BY `name` DESC',
    );
  });

  it('ignores an empty order object', () => {
    assert.equal(
      mysql(build.select<Row>({table: 't', order: {}})).sql,
      'SELECT * FROM `t`',
    );
  });

  it('rejects an invalid column name', () => {
    assert.throws(
      () =>
        build.select<Row>({table: 't', order: {'name; DROP TABLE t': 'asc'}}),
      /Invalid column name in ORDER BY/,
    );
  });

  it('rejects an invalid direction', () => {
    assert.throws(
      () => build.select<Row>({table: 't', order: {name: 'sideways' as any}}),
      /Invalid direction in ORDER BY/,
    );
  });
});

describe('limit', () => {
  for (const limit of ['10', '5, 10', '10 OFFSET 5', '10 offset 5']) {
    it(`accepts "${limit}"`, () => {
      assert.equal(
        mysql(build.select<Row>({table: 't', limit})).sql,
        `SELECT * FROM \`t\` LIMIT ${limit}`,
      );
    });
  }

  for (const limit of ['-1', '10; DROP TABLE t', '1 OR 1=1', 'ten', '10,']) {
    it(`rejects "${limit}"`, () => {
      assert.throws(
        () => build.select<Row>({table: 't', limit}),
        /Invalid LIMIT clause/,
      );
    });
  }
});

describe('insert', () => {
  it('inserts one record with one placeholder per column', () => {
    const statement = build.insert<Row>({
      table: 't',
      columns: ['name', 'age'],
      records: [{name: 'Ada', age: 36}],
    });
    assert.deepStrictEqual(mysql(statement), {
      sql: 'INSERT INTO `t` (`name`, `age`) VALUES (?, ?)',
      values: ['Ada', 36],
    });
  });

  it('inserts several records in one statement', () => {
    const statement = build.insert<Row>({
      table: 't',
      columns: ['name', 'age'],
      records: [
        {name: 'Ada', age: 36},
        {name: 'Alan', age: 41},
      ],
    });
    assert.deepStrictEqual(mysql(statement), {
      sql: 'INSERT INTO `t` (`name`, `age`) VALUES (?, ?), (?, ?)',
      values: ['Ada', 36, 'Alan', 41],
    });
  });

  it('takes the values in the order of the columns', () => {
    const statement = build.insert<Row>({
      table: 't',
      columns: ['age', 'name'],
      records: [{name: 'Ada', age: 36}],
    });
    assert.deepStrictEqual(mysql(statement).values, [36, 'Ada']);
  });

  it('uses DEFAULT for a column missing from a record', () => {
    const statement = build.insert<Row>({
      table: 't',
      columns: ['name', 'age'],
      records: [{name: 'Ada', age: 36}, {name: 'Alan'}],
    });
    assert.deepStrictEqual(mysql(statement), {
      sql: 'INSERT INTO `t` (`name`, `age`) VALUES (?, ?), (?, DEFAULT)',
      values: ['Ada', 36, 'Alan'],
    });
  });

  it('rejects a record that is not an object', () => {
    assert.throws(
      () => build.insert<Row>({table: 't', columns: ['name'], records: [{name: 'Ada'}, null as any]}),
      /Invalid record at index 1/,
    );
  });
});

describe('update', () => {
  it('sets the columns and filters with where', () => {
    const statement = build.update<Row>({
      table: 't',
      update: {name: 'Ada', age: 37},
      where: {id: 1},
    });
    assert.deepStrictEqual(mysql(statement), {
      sql: 'UPDATE `t` SET `name` = ?, `age` = ? WHERE `id` = ?',
      values: ['Ada', 37, 1],
    });
  });

  it('updates every row without where', () => {
    const statement = build.update<Row>({table: 't', update: {active: false}});
    assert.deepStrictEqual(mysql(statement), {
      sql: 'UPDATE `t` SET `active` = ?',
      values: [false],
    });
  });

  it(
    'quotes the column names in SET',
    () => {
      const statement = build.update<Row>({table: 't', update: {name: 'Ada'}});
      assert.equal(mysql(statement).sql, 'UPDATE `t` SET `name` = ?');
    },
  );
});

describe('del', () => {
  it('deletes with where', () => {
    assert.deepStrictEqual(
      mysql(build.del<Row>({table: 't', where: {id: 1}})),
      {
        sql: 'DELETE FROM `t` WHERE `id` = ?',
        values: [1],
      },
    );
  });

  it('deletes every row without where', () => {
    assert.deepStrictEqual(mysql(build.del<Row>({table: 't'})), {
      sql: 'DELETE FROM `t`',
      values: [],
    });
  });

  it('deletes every row with an empty where object, like MongoDB', () => {
    assert.deepStrictEqual(mysql(build.del<Row>({table: 't', where: {}})), {
      sql: 'DELETE FROM `t`',
      values: [],
    });
  });
});

describe('identifiers', () => {
  // Keys of where, update and insert objects may come from untrusted input
  // (a request body): a key must never change the shape of the statement.
  const hostile = "name` = 'x' OR 1=1 OR `name";

  it('rejects a hostile table name', () => {
    assert.throws(() => build.select<Row>({table: 't` WHERE 1=1 -- '}), /Invalid table name/);
    assert.throws(() => build.del<Row>({table: 'a b'}), /Invalid table name/);
  });

  it('rejects a hostile column in where, also inside root and filter operators', () => {
    assert.throws(() => where({[hostile]: 'x'}), /Invalid column name in WHERE/);
    assert.throws(() => where({[hostile]: {$gt: 1}}), /Invalid column name in WHERE/);
    assert.throws(() => where({[hostile]: /x/}), /Invalid column name in WHERE/);
    assert.throws(() => where({$or: [{name: 'a'}, {$and: [{[hostile]: 1}]}]}), /Invalid column name in WHERE/);
  });

  it('rejects a hostile column in SET, including a subquery', () => {
    for (const key of ['price = 0, name', 'name = (SELECT CURRENT_USER()), age', 'name`']) {
      assert.throws(
        () => build.update<Row>({table: 't', update: {[key]: 1} as any}),
        /Invalid column name in SET/,
      );
    }
  });

  it('rejects a hostile column in INSERT', () => {
    assert.throws(
      () => build.insert<Row>({table: 't', columns: ['name`) VALUES (1) -- ' as any], records: [{}]}),
      /Invalid column name in INSERT/,
    );
  });

  it('keeps camelCase columns in SET for PostgreSQL', () => {
    const statement = build.update<{createdAt: Date}>({table: 't', update: {createdAt: new Date(0)}});
    assert.equal(statement.postgres().sql, 'UPDATE `t` SET `createdAt` = $1');
  });

  it('throws on an empty update object', () => {
    assert.throws(() => build.update<Row>({table: 't', update: {}}), /Nothing to update/);
  });
});

describe('empty lists and empty root operators', () => {
  it('$in [] combined with another operator still matches no row', () => {
    assert.deepStrictEqual(where({age: {$in: [], $lt: 30}}), {
      sql: 'SELECT * FROM `t` WHERE 1 = 0 AND `age` < ?',
      values: [30],
    });
  });

  it('$nin [] excludes no row', () => {
    assert.deepStrictEqual(where({id: {$nin: []}}), {
      sql: 'SELECT * FROM `t` WHERE 1 = 1',
      values: [],
    });
  });

  it('$in with a value that is not an array throws', () => {
    assert.throws(() => where({id: {$in: 3}}), /Operator IN must have an Array as value/);
  });

  it('$and [] matches every row and $or [] matches none', () => {
    assert.equal(where({$and: []}).sql, 'SELECT * FROM `t` WHERE 1 = 1');
    assert.equal(where({$or: []}).sql, 'SELECT * FROM `t` WHERE 1 = 0');
  });

  it('an empty object inside a root operator matches every row', () => {
    assert.equal(where({$or: [{}, {id: 1}]}).sql, 'SELECT * FROM `t` WHERE (1 = 1 OR `id` = ?)');
  });
});

describe('null, $not, RegExp and non-plain values', () => {
  it('$eq null and $ne null become IS NULL and IS NOT NULL', () => {
    assert.equal(where({name: {$eq: null}}).sql, 'SELECT * FROM `t` WHERE `name` IS NULL');
    assert.equal(where({name: {$ne: null}}).sql, 'SELECT * FROM `t` WHERE `name` IS NOT NULL');
  });

  it('$not wraps a filter with several operators', () => {
    assert.deepStrictEqual(where({age: {$not: {$gt: 5, $lt: 9}}}), {
      sql: 'SELECT * FROM `t` WHERE NOT (`age` > ? AND `age` < ?)',
      values: [5, 9],
    });
  });

  it('$not accepts a RegExp', () => {
    const statement = build.select<Row>({table: 't', where: {name: {$not: /^a/i}} as any});
    assert.deepStrictEqual(statement.mysql(), {
      sql: 'SELECT * FROM `t` WHERE NOT (`name` REGEXP ?)',
      values: ['(?i)^a'],
    });
    assert.deepStrictEqual(statement.postgres(), {
      sql: 'SELECT * FROM `t` WHERE NOT (`name` ~* $1)',
      values: ['^a'],
    });
  });

  it('$not with a plain value throws', () => {
    assert.throws(() => where({age: {$not: 5}}), /Operator \$not must have/);
  });

  it('ignores the g and y flags and rejects flags without an SQL equivalent', () => {
    assert.deepStrictEqual(where({name: /^a/gy}).values, ['(?-i)^a']);
    for (const re of [/^a/m, /^a/s, /^a/u]) {
      assert.throws(() => where({name: re}), /Unsupported RegExp flags/);
    }
  });

  it('compares a Buffer as a value', () => {
    const id = Buffer.from('00ff', 'hex');
    assert.deepStrictEqual(where({id}), {
      sql: 'SELECT * FROM `t` WHERE `id` = ?',
      values: [id],
    });
  });

  it('compares a Uint8Array and an array as values', () => {
    const bytes = new Uint8Array([1, 2]);
    assert.deepStrictEqual(where({id: bytes}).values, [bytes]);
    assert.deepStrictEqual(where({tags: ['a', 'b']}).values, [['a', 'b']]);
  });

  it('treats an object without prototype as an operator map', () => {
    const op = Object.assign(Object.create(null), {$gt: 1});
    assert.equal(where({age: op}).sql, 'SELECT * FROM `t` WHERE `age` > ?');
  });
});
