/**
 *
 * MySQL Client module
 *
 * @packageDocumentation
 *
 */

import mysql from 'mysql2/promise';
import {log, log_query} from '../log/index';
import {SQLStatement} from '../sql/template';

export type MySQLClientParams = {
  uri: string;
  usePool?: boolean;
  timezone?: string;
};

/**
 * MySQL has no boolean type: BOOLEAN is TINYINT(1) and comes back as 0 or 1.
 * TINYINT(1) columns are returned as booleans, as the boolean fields of the
 * atom types declare; every other column keeps the default conversion.
 */
function _boolean_type_cast(field: any, next: () => unknown): unknown {
  if (field.type === 'TINY' && field.length === 1) {
    const value = next();
    return value === null ? null : Number(value) !== 0;
  }
  return next();
}

export class MySQLClient {
  public pool?: mysql.Pool;
  public mainConnection: mysql.Connection | undefined;
  protected uri: string;
  protected timezone: string;
  protected usePool: boolean;
  constructor(params: MySQLClientParams) {
    this.uri = params.uri;
    this.timezone = params.timezone || '+00:00';
    this.usePool = params.usePool === true;
    if (this.usePool) {
      this.pool = this._create_pool();
    }
  }
  public async exe(sql: string | SQLStatement, values?: any): Promise<any[]> {
    // Handle SQLStatement objects
    if (sql instanceof SQLStatement) {
      const {sql: query, values: params} = sql.mysql();
      return this.exe(query, params);
    }

    log_query(sql, values);
    if (!this.pool && this.usePool) {
      // The pool was ended by disconnect(): open a new one
      this.pool = this._create_pool();
    }
    if (this.pool) {
      return await this._execute_from_pool_connection(sql, values);
    }
    if (!this.mainConnection) {
      await this.connect();
    }
    // NOTE: For some reason they removed the execute method from the typescript
    // declaration file. The execute method is still in the javascript
    const [rows, fields] = await (this.mainConnection as any).execute(sql, values);
    return [rows, fields];
  }
  public async connect() {
    log.trace(`Connecting to MySQL database...`);
    this.mainConnection = await mysql.createConnection({
      uri: this.uri,
      namedPlaceholders: true,
      timezone: this.timezone,
      typeCast: _boolean_type_cast,
    });
    log.debug(`Connected to MySQL database`);
  }
  /**
   * Close the connection and the pool. A later exe() connects again.
   */
  public async disconnect() {
    log.trace(`Disconnecting from MySQL database...`);
    const connection = this.mainConnection;
    const pool = this.pool;
    this.mainConnection = undefined;
    this.pool = undefined;
    await connection?.end();
    await pool?.end();
    log.debug(`Disconnected from MySQL database`);
  }
  private _create_pool(): mysql.Pool {
    return mysql.createPool({
      uri: this.uri,
      namedPlaceholders: true,
      timezone: this.timezone,
      typeCast: _boolean_type_cast,
    });
  }
  private async _execute_from_pool_connection(sql: string, values?: any) {
    if (!this.pool) {
      throw new Error(`Pool was not initialized`);
    }
    log.trace(`Retrieving pool connection...`);
    const pool_connection = await this.pool.getConnection();
    log.trace(`[${pool_connection.threadId}] Retrieved pool connection`);
    // Released in finally: a query that throws must still hand the connection
    // back, or every failure leaks one until the pool runs dry.
    try {
      // NOTE: For some reason they removed the execute method from the typescript
      // declaration file. The execute method is still in the javascript
      const [rows, fields] = await (pool_connection as any).execute(sql, values);
      return [rows, fields];
    } finally {
      log.trace(`Releasing pool connection...`);
      pool_connection.release();
      log.trace(`[${pool_connection.threadId}] Released pool connection`);
    }
  }
}
