/**
 *
 * PostgreSQL Atom client module
 *
 */


import {PostgreSQLClient} from '../client/postgresql';
import * as sql from '../sql/index';

import * as atom_types from '../types/atom';
import * as where_types from '../types/where';
import * as sql_types from '../types/sql';

export class PostgreSQLAtomClient<S extends atom_types.postgresql_atom> {

  constructor(
    public client: PostgreSQLClient,
    public name: string
  ) {}

  public async getAtom(where: where_types.Where<S>): Promise<S | null> {
    const query = sql.build.select({
      table: this.name,
      where,
      limit: '1',
    });
    const [rows] = await this.client.exe(query);
    if (Array.isArray(rows) && rows[0]) {
      return rows[0] as S;
    }
    return null;
  }

  public async getAtoms({
    where,
    order,
    limit,
  }: {
    where?: where_types.Where<S>;
    order?: sql_types.OrderBy;
    limit?: string;
  }): Promise<S[]> {
    const query = sql.build.select({
      table: this.name,
      where,
      order,
      limit,
    });
    const [rows] = await this.client.exe(query);
    if (Array.isArray(rows)) {
      return rows as S[];
    }
    return [];
  }

  public async putAtom(shape: Partial<S>): Promise<any> {
    const columns:(keyof S)[] = [];
    for(const [key, _] of Object.entries(shape)){
      columns.push(key as keyof S);
    }
    const query = sql.build.insert({
      table: this.name,
      columns,
      records: [shape]
    });
    const response = await this.client.exe(query);
    return response;
  }

  public async putAtoms(shapes: Partial<S>[]): Promise<any> {
    if(!Array.isArray(shapes) || shapes.length < 1){
      return null;
    }
    // Columns from every record: a key missing from one record gets the
    // column DEFAULT there, and a key present only in a later record is kept.
    const columns = new Set<keyof S>();
    shapes.forEach((shape, i) => {
      if(!shape || typeof shape !== 'object'){
        throw new Error(`Invalid record at index ${i}: expected an object`);
      }
      for(const key of Object.keys(shape)){
        columns.add(key as keyof S);
      }
    });
    const query = sql.build.insert({
      table: this.name,
      columns: [...columns],
      records: shapes
    });
    const response = await this.client.exe(query);
    return response;
  }

  /**
   * Update the rows that match `where`.
   * A missing or empty `where` updates every row, like MongoDB updateMany({}).
   */
  public async updateAtoms(
    atom: Partial<S>,
    where?: where_types.Where<S>,
  ): Promise<any> {
    const query = sql.build.update({
      table: this.name,
      where,
      update: atom
    });
    const response = await this.client.exe(query);
    return response;
  }

  /**
   * Delete the rows that match `where`.
   * An empty `where` deletes every row, like MongoDB deleteMany({}).
   */
  public async deleteAtoms(where: where_types.Where<S>): Promise<any> {
    const query = sql.build.del({
      table: this.name,
      where,
    });
    const response = await this.client.exe(query);
    return response;
  }

  public async countAtoms(where?: where_types.Where<S>): Promise<number> {
    const query = sql.build.select({
      projection: ['COUNT(*) as count'],
      table: this.name,
      where,
    });
    const [rows] = await this.client.exe(query);
    if (Array.isArray(rows) && rows[0]) {
      const count = (rows[0] as any).count;
      return typeof count === 'string' ? parseInt(count, 10) : (count || 0);
    }
    return 0;
  }
}
