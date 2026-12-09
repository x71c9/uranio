/**
 * Unit tests for PostgreSQL client
 * Tests parameter conversion and query building
 */

import {describe, it, beforeEach, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {PostgreSQLClient} from '../../../src/client/postgresql';
import {SQLStatement} from '../../../src/sql/template';

describe('PostgreSQL Client', () => {
  describe('_convert_named_to_positional', () => {
    let client: PostgreSQLClient;

    beforeEach(() => {
      client = new PostgreSQLClient({
        uri: 'postgresql://test:test@localhost:5432/test',
        usePool: false,
      });
    });

    afterEach(async () => {
      if (client) {
        await client.disconnect();
      }
    });

    it('should convert named parameters to positional parameters', () => {
      const sql =
        'SELECT * FROM "users" WHERE "name" = :x0000 AND "age" = :x0001';
      const namedParams = {
        x0000: 'John',
        x0001: 30,
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      assert.equal(
        result.query,
        'SELECT * FROM "users" WHERE "name" = $1 AND "age" = $2',
      );
      assert.deepStrictEqual(result.paramValues, ['John', 30]);
    });

    it('should handle INSERT with duplicate Date values', () => {
      const now = new Date('2026-02-28T15:54:31.000Z');
      const sql =
        'INSERT INTO "bit" ("id", "created_at", "updated_at") VALUES (:x0000, :x0001, :x0002)';
      const namedParams = {
        x0000: '6e358feb-de2b-46b5-9046-29662d00e58a',
        x0001: now,
        x0002: now, // Same Date value as x0001
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      // Each parameter should have its own index, even if values are the same
      assert.equal(
        result.query,
        'INSERT INTO "bit" ("id", "created_at", "updated_at") VALUES ($1, $2, $3)',
      );
      assert.deepStrictEqual(result.paramValues, [
        '6e358feb-de2b-46b5-9046-29662d00e58a',
        now,
        now,
      ]);
      assert.equal(result.paramValues.length, 3);
    });

    it('should handle INSERT with all columns having duplicate Date values', () => {
      const now = new Date('2026-02-28T15:54:31.000Z');
      const sql =
        'INSERT INTO "bit" ("id", "modulo", "created_at", "updated_at", "content", "frequency", "timezone", "active", "owner") VALUES (:x0000, :x0001, :x0002, :x0003, :x0004, :x0005, :x0006, :x0007, :x0008)';
      const namedParams = {
        x0000: '6e358feb-de2b-46b5-9046-29662d00e58a',
        x0001: 0,
        x0002: now,
        x0003: now, // Same as x0002
        x0004: 'Bit numero 1',
        x0005: 2,
        x0006: 'UTC',
        x0007: true,
        x0008: 'fe54aaa4-830b-44c9-85a3-e54343feaf08',
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      // Should create parameters $1 through $9 without skipping any
      assert.equal(
        result.query,
        'INSERT INTO "bit" ("id", "modulo", "created_at", "updated_at", "content", "frequency", "timezone", "active", "owner") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      );
      assert.equal(result.paramValues.length, 9);
      assert.equal(
        result.paramValues[0],
        '6e358feb-de2b-46b5-9046-29662d00e58a',
      );
      assert.equal(result.paramValues[1], 0);
      assert.equal(result.paramValues[2], now);
      assert.equal(result.paramValues[3], now);
      assert.equal(result.paramValues[4], 'Bit numero 1');
      assert.equal(result.paramValues[5], 2);
      assert.equal(result.paramValues[6], 'UTC');
      assert.equal(result.paramValues[7], true);
      assert.equal(
        result.paramValues[8],
        'fe54aaa4-830b-44c9-85a3-e54343feaf08',
      );

      // Verify no $10 or higher parameter numbers are created
      assert.ok(!result.query.includes('$10'));
      // Verify all parameters $1-$9 are present
      for (let i = 1; i <= 9; i++) {
        assert.ok(result.query.includes(`$${i}`));
      }
    });

    it('keeps the order of a positional values array with more than ten parameters', () => {
      // A SQLStatement (what the query builder produces) is already positional;
      // running its values array through the named conversion sorted the
      // indexes as strings and swapped $3 with $11 on statements with eleven
      // or more parameters.
      const columns = [
        'c1',
        'c2',
        'c3',
        'c4',
        'c5',
        'c6',
        'c7',
        'c8',
        'c9',
        'c10',
        'c11',
      ];
      const values = [
        'v1',
        'v2',
        'v3',
        'v4',
        'v5',
        'v6',
        'v7',
        'v8',
        'v9',
        'v10',
        'v11',
      ];
      const statement = new SQLStatement(
        [
          'INSERT INTO `t` (' + columns.join(', ') + ') VALUES (',
          ...Array(10).fill(', '),
          ')',
        ],
        values,
      );

      const fromStatement = (client as any)._prepare(statement);
      assert.equal(
        fromStatement.query,
        'INSERT INTO "t" (c1, c2, c3, c4, c5, c6, c7, c8, c9, c10, c11) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
      );
      assert.deepStrictEqual(fromStatement.paramValues, values);

      const fromArray = (client as any)._prepare(
        'SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11',
        values,
      );
      assert.deepStrictEqual(fromArray.paramValues, values);
    });

    it('should handle duplicate string values', () => {
      const sql =
        'INSERT INTO "users" ("name", "email") VALUES (:x0000, :x0001)';
      const namedParams = {
        x0000: 'test@example.com',
        x0001: 'test@example.com', // Same value
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      assert.equal(
        result.query,
        'INSERT INTO "users" ("name", "email") VALUES ($1, $2)',
      );
      assert.deepStrictEqual(result.paramValues, [
        'test@example.com',
        'test@example.com',
      ]);
      assert.equal(result.paramValues.length, 2);
    });

    it('should handle duplicate number values', () => {
      const sql = 'INSERT INTO "config" ("min", "max") VALUES (:x0000, :x0001)';
      const namedParams = {
        x0000: 100,
        x0001: 100, // Same value
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      assert.equal(
        result.query,
        'INSERT INTO "config" ("min", "max") VALUES ($1, $2)',
      );
      assert.deepStrictEqual(result.paramValues, [100, 100]);
      assert.equal(result.paramValues.length, 2);
    });

    it('should convert MySQL backticks to PostgreSQL double quotes', () => {
      const sql = 'SELECT * FROM `users` WHERE `name` = :x0000';
      const namedParams = {
        x0000: 'John',
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      assert.equal(result.query, 'SELECT * FROM "users" WHERE "name" = $1');
      assert.deepStrictEqual(result.paramValues, ['John']);
    });

    it('should handle empty parameters', () => {
      const sql = 'SELECT * FROM "users"';

      const result = (client as any)._convert_named_to_positional(sql, {});

      assert.equal(result.query, 'SELECT * FROM "users"');
      assert.deepStrictEqual(result.paramValues, []);
    });

    it('should handle undefined parameters', () => {
      const sql = 'SELECT * FROM "users"';

      const result = (client as any)._convert_named_to_positional(sql);

      assert.equal(result.query, 'SELECT * FROM "users"');
      assert.deepStrictEqual(result.paramValues, []);
    });

    it('should maintain parameter order based on sorted keys', () => {
      const sql =
        'INSERT INTO "users" ("id", "name", "age") VALUES (:x0002, :x0000, :x0001)';
      const namedParams = {
        x0002: '123',
        x0000: 'John',
        x0001: 30,
      };

      const result = (client as any)._convert_named_to_positional(
        sql,
        namedParams,
      );

      // Keys are sorted, so x0000, x0001, x0002
      assert.equal(
        result.query,
        'INSERT INTO "users" ("id", "name", "age") VALUES ($3, $1, $2)',
      );
      assert.deepStrictEqual(result.paramValues, ['John', 30, '123']);
    });
  });
});
