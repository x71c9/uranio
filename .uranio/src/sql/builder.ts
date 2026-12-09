/**
 * Simplified SQL query builder
 * Much simpler than full_query.ts + param_query.ts
 *
 * Key differences:
 * - Uses template literals internally (no string replacement bugs)
 * - Direct parameterization (no two-stage conversion)
 * - Each value gets its own parameter (no duplicate value issues)
 *
 * @packageDocumentation
 */

import {SQL, SQLStatement, REGEXP_OPERATOR, REGEXP_OPERATOR_CI, RegexpPattern} from './template';
import * as atom_types from '../types/atom';
import * as where_types from '../types/where';
import * as sql_types from '../types/sql';

/**
 * Build a SELECT query
 */
export function select<S extends atom_types.atom>({
  projection = ['*'],
  table,
  where,
  order,
  limit,
}: {
  projection?: string[];
  table: string;
  where?: where_types.Where<S>;
  order?: sql_types.OrderBy;
  limit?: string;
}): SQLStatement {
  // Start with SELECT columns FROM table
  const cols = projection.join(', ');
  let query = new SQLStatement([`SELECT ${cols} FROM ${_identifier(table, 'table')}`], []);

  _append_where(query, where);

  // Add ORDER BY
  if (order && Object.keys(order).length > 0) {
    query.append(_orderBy(order));
  }

  // Add LIMIT
  if (limit) {
    query.append(_limit(limit));
  }

  return query;
}

/**
 * Build an INSERT query
 */
export function insert<S extends atom_types.atom>({
  table,
  columns,
  records,
}: {
  table: string;
  columns: (keyof S)[];
  records: Partial<S>[];
}): SQLStatement {
  const colNames = columns.map(c => _identifier(String(c), 'INSERT')).join(', ');
  let query = new SQLStatement([`INSERT INTO ${_identifier(table, 'table')} (${colNames}) VALUES `], []);

  // Add each record as (?, ?, ?) with actual values
  for (let i = 0; i < records.length; i++) {
    if (i > 0) query.append(', ');

    query.append('(');
    for (let j = 0; j < columns.length; j++) {
      if (j > 0) query.append(', ');
      const col = columns[j];
      const rec = records[i];
      if (!rec || typeof rec !== 'object') {
        throw new Error(`Invalid record at index ${i}: expected an object`);
      }
      if (col) {
        // A column missing from this record gets its DEFAULT (NULL if none)
        const value = rec[col];
        if (value === undefined) {
          query.append('DEFAULT');
        } else {
          query.append(SQL`${value}`);
        }
      }
    }
    query.append(')');
  }

  return query;
}

/**
 * Build an UPDATE query
 */
export function update<S extends atom_types.atom>({
  table,
  update,
  where,
}: {
  table: string;
  update: Partial<S>;
  where?: where_types.Where<S>;
}): SQLStatement {
  let query = new SQLStatement([`UPDATE ${_identifier(table, 'table')} SET `], []);

  // Add SET clause
  const keys = Object.keys(update);
  if (keys.length === 0) {
    throw new Error('Nothing to update: the update object is empty');
  }
  for (let i = 0; i < keys.length; i++) {
    if (i > 0) query.append(', ');
    const key = keys[i];
    if (key) {
      const value = (update as any)[key];
      query.append(`${_identifier(key, 'SET')} = `).append(SQL`${value}`);
    }
  }

  _append_where(query, where);

  return query;
}

/**
 * Build a DELETE query
 */
export function del<S extends atom_types.atom>({
  table,
  where,
}: {
  table: string;
  where?: where_types.Where<S>;
}): SQLStatement {
  let query = new SQLStatement([`DELETE FROM ${_identifier(table, 'table')}`], []);

  _append_where(query, where);

  return query;
}

/**
 * Build WHERE clause
 */
function _where<S extends atom_types.atom>(where: where_types.Where<S>): SQLStatement {
  const parts: SQLStatement[] = [];

  for (const [key, value] of Object.entries(where)) {
    // Root operators: $and, $or, $nor
    if (sql_types.root_operators.includes(key as sql_types.RootOperator)) {
      if (!Array.isArray(value)) {
        throw new Error(`Root operator '${key}' must have an Array as value`);
      }

      if (value.length === 0) {
        // No clause: $and and $nor match every row, $or matches none.
        parts.push(new SQLStatement([key === '$or' ? '1 = 0' : '1 = 1'], []));
        continue;
      }
      const subclauses = value.map(el => _where(el));
      // $nor is NOT (a OR b): SQL has no NOR operator
      const op = key === '$and' ? ' AND ' : ' OR ';

      let combined = new SQLStatement([key === '$nor' ? 'NOT (' : '('], []);
      const firstClause = subclauses[0];
      if (firstClause) {
        combined.append(firstClause);
      }
      for (let i = 1; i < subclauses.length; i++) {
        const clause = subclauses[i];
        if (clause) {
          combined.append(op).append(clause);
        }
      }
      combined.append(')');
      parts.push(combined);
      continue;
    }

    // RegExp
    if (value instanceof RegExp) {
      parts.push(_regexp(_identifier(key, 'WHERE'), value));
      continue;
    }

    // Filter operators: {age: {$gte: 18}}. Only plain objects are operator
    // maps: Date, Buffer, Uint8Array and arrays are values to compare.
    if (_is_plain_object(value)) {
      if (Object.keys(value).length === 0) {
        throw new Error('Cannot compare to empty object value');
      }
      parts.push(_filter(key, value as sql_types.Operator));
      continue;
    }

    // Simple equality
    parts.push(_compare(_identifier(key, 'WHERE'), '=', value));
  }

  // Join with AND; an empty object matches every row
  if (parts.length === 0) {
    return new SQLStatement(['1 = 1'], []);
  }
  let result = parts[0]!;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (part) {
      result.append(' AND ').append(part);
    }
  }
  return result;
}

/**
 * Build filter operators like {$gte: 18, $lte: 65}
 */
function _filter(column: string, operator: sql_types.Operator): SQLStatement {
  const col = _identifier(column, 'WHERE');
  const parts: SQLStatement[] = [];

  for (const [key, value] of Object.entries(operator)) {
    switch (key) {
      case '$eq':
        parts.push(_compare(col, '=', value));
        break;
      case '$gt':
        parts.push(new SQLStatement([`${col} > `], []).append(SQL`${value}`));
        break;
      case '$gte':
        parts.push(new SQLStatement([`${col} >= `], []).append(SQL`${value}`));
        break;
      case '$lt':
        parts.push(new SQLStatement([`${col} < `], []).append(SQL`${value}`));
        break;
      case '$lte':
        parts.push(new SQLStatement([`${col} <= `], []).append(SQL`${value}`));
        break;
      case '$ne':
        parts.push(_compare(col, '<>', value));
        break;
      case '$in':
        // IN () is not valid SQL: an empty list matches no row
        parts.push(_list(col, 'IN', value, '1 = 0'));
        break;
      case '$nin':
        // NOT IN () is not valid SQL: an empty list excludes no row
        parts.push(_list(col, 'NOT IN', value, '1 = 1'));
        break;
      case '$exists':
        const suffix = value === true ? ' IS NOT NULL' : ' IS NULL';
        parts.push(new SQLStatement([`${col}${suffix}`], []));
        break;
      case '$not': {
        // {$not: {$gt: 5}} or {$not: /re/}, as in MongoDB
        let inner: SQLStatement;
        if (value instanceof RegExp) {
          inner = _regexp(col, value);
        } else if (_is_plain_object(value) && Object.keys(value).length > 0) {
          inner = _filter(column, value as sql_types.Operator);
        } else {
          throw new Error('Operator $not must have an operator object or a RegExp as value');
        }
        parts.push(new SQLStatement(['NOT ('], []).append(inner).append(')'));
        break;
      }
      default:
        throw new Error(`Invalid filter operator: ${key}`);
    }
  }

  // Join with AND
  if (parts.length === 0) {
    return new SQLStatement([''], []);
  }
  let result = parts[0]!;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (part) {
      result.append(' AND ').append(part);
    }
  }
  return result;
}

/**
 * Build `col = ?` or `col <> ?`. A null value becomes IS NULL / IS NOT NULL,
 * because `col = NULL` is never true in SQL.
 */
function _compare(col: string, op: '=' | '<>', value: unknown): SQLStatement {
  if (value === null) {
    return new SQLStatement([`${col} ${op === '=' ? 'IS NULL' : 'IS NOT NULL'}`], []);
  }
  return new SQLStatement([`${col} ${op} `], []).append(SQL`${value}`);
}

/**
 * Build a regular expression match, case-sensitive unless the RegExp has the
 * `i` flag, on both dialects (see RegexpPattern in template.ts). `g` and `y`
 * do not change a match and are ignored; other flags have no equivalent with
 * the same meaning and are rejected.
 */
function _regexp(col: string, re: RegExp): SQLStatement {
  const unsupported = re.flags.replace(/[igy]/g, '');
  if (unsupported) {
    throw new Error(`Unsupported RegExp flags in WHERE: "${unsupported}"`);
  }
  const ignoreCase = re.flags.includes('i');
  const op = ignoreCase ? REGEXP_OPERATOR_CI : REGEXP_OPERATOR;
  return new SQLStatement([`${col} ${op} `], []).append(
    SQL`${new RegexpPattern(re.source, ignoreCase)}`,
  );
}

/**
 * True for objects created by {} or Object.create(null): only these are
 * operator maps in a where clause.
 */
function _is_plain_object(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Build `col IN (?, ?)` or `col NOT IN (?, ?)`; an empty list gives `empty`
 */
function _list(col: string, op: 'IN' | 'NOT IN', value: unknown, empty: string): SQLStatement {
  if (!Array.isArray(value)) {
    throw new Error(`Operator ${op} must have an Array as value`);
  }
  if (value.length === 0) {
    return new SQLStatement([empty], []);
  }
  const stmt = new SQLStatement([`${col} ${op} (`], []);
  stmt.append(SQL`${value[0]}`);
  for (let i = 1; i < value.length; i++) {
    stmt.append(', ').append(SQL`${value[i]}`);
  }
  return stmt.append(')');
}

/**
 * Append ` WHERE ...` when the where object has at least one key.
 * An empty or missing where object matches every row, like MongoDB.
 */
function _append_where<S extends atom_types.atom>(
  query: SQLStatement,
  where?: where_types.Where<S>,
): void {
  if (where && Object.keys(where).length > 0) {
    query.append(' WHERE ').append(_where(where));
  }
}

const VALID_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Validate a table or column name and quote it with backticks.
 * Names come from object keys, which may come from untrusted input: anything
 * outside [a-zA-Z0-9_] is rejected, so a name cannot break out of the quotes.
 */
function _identifier(name: string, context: 'table' | 'INSERT' | 'SET' | 'WHERE' | 'ORDER BY'): string {
  if (!VALID_IDENTIFIER.test(name)) {
    throw new Error(
      context === 'table'
        ? `Invalid table name: "${name}"`
        : `Invalid column name in ${context}: "${name}"`,
    );
  }
  return `\`${name}\``;
}

/**
 * Build ORDER BY clause (returns plain string - no params)
 */
function _orderBy(order: sql_types.OrderBy): string {
  const VALID_DIR = ['asc', 'desc'];

  const parts: string[] = [];
  for (const [col, dir] of Object.entries(order)) {
    const quoted = _identifier(col, 'ORDER BY');
    const normalized = dir.toLowerCase();
    if (!VALID_DIR.includes(normalized)) {
      throw new Error(`Invalid direction in ORDER BY: "${dir}"`);
    }
    parts.push(`${quoted} ${normalized.toUpperCase()}`);
  }

  return ` ORDER BY ${parts.join(', ')}`;
}

/**
 * Build LIMIT clause (returns plain string - no params)
 */
function _limit(limit: string): string {
  const pattern = /^(\d+)(?:\s*,\s*(\d+)|\s+OFFSET\s+(\d+))?$/i;
  if (!pattern.test(limit)) {
    throw new Error(`Invalid LIMIT clause: "${limit}"`);
  }
  return ` LIMIT ${limit}`;
}
