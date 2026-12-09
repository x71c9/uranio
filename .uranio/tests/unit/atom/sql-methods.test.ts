/**
 *
 * Unit tests for the methods of the MySQL and PostgreSQL atom clients other
 * than countAtoms (src/atom/mysql.ts, src/atom/postgresql.ts).
 *
 * The two classes share the same code, so every test runs on both. The
 * database client is a mock whose `exe` receives the SQLStatement; the SQL is
 * checked in its MySQL form.
 *
 */

import {describe, it, beforeEach, mock, Mock} from 'node:test';
import assert from 'node:assert/strict';
import {MySQLAtomClient} from '../../../src/atom/mysql';
import {PostgreSQLAtomClient} from '../../../src/atom/postgresql';
import {SQLStatement} from '../../../src/sql/template';

type Person = {
  id: number;
  name: string;
  age: number;
};

type ExeMock = Mock<(statement: SQLStatement) => Promise<any>>;

type AtomClient = {
  getAtom(where: any): Promise<Person | null>;
  getAtoms(params: {
    where?: any;
    order?: any;
    limit?: string;
  }): Promise<Person[]>;
  putAtom(shape: Partial<Person>): Promise<any>;
  putAtoms(shapes: Partial<Person>[]): Promise<any>;
  updateAtoms(atom: Partial<Person>, where?: any): Promise<any>;
  deleteAtoms(where: any): Promise<any>;
};

const implementations: [
  string,
  new (client: any, name: string) => AtomClient,
][] = [
  ['MySQLAtomClient', MySQLAtomClient as any],
  ['PostgreSQLAtomClient', PostgreSQLAtomClient as any],
];

for (const [class_name, AtomClass] of implementations) {
  describe(class_name, () => {
    let exe: ExeMock;
    let atoms: AtomClient;

    function respond(result: unknown) {
      exe.mock.mockImplementation(async () => result as any);
    }

    function sent(index = 0) {
      const call = exe.mock.calls[index];
      assert.ok(call, `exe was not called ${index + 1} time(s)`);
      return call.arguments[0].mysql();
    }

    beforeEach(() => {
      exe = mock.fn(async () => [[], []]);
      atoms = new AtomClass({exe}, 'people');
    });

    describe('getAtom', () => {
      it('selects one row with the where clause', async () => {
        respond([[{id: 1, name: 'Ada', age: 36}], []]);
        const person = await atoms.getAtom({name: 'Ada'});
        assert.deepStrictEqual(person, {id: 1, name: 'Ada', age: 36});
        assert.deepStrictEqual(sent(), {
          sql: 'SELECT * FROM `people` WHERE `name` = ? LIMIT 1',
          values: ['Ada'],
        });
      });

      it('returns null when no row matches', async () => {
        respond([[], []]);
        assert.equal(await atoms.getAtom({name: 'Nobody'}), null);
      });

      it('returns null when the rows are not an array', async () => {
        respond([undefined, []]);
        assert.equal(await atoms.getAtom({name: 'Ada'}), null);
      });
    });

    describe('getAtoms', () => {
      it('selects the rows with where, order and limit', async () => {
        const rows = [
          {id: 1, name: 'Ada', age: 36},
          {id: 2, name: 'Alan', age: 41},
        ];
        respond([rows, []]);
        const people = await atoms.getAtoms({
          where: {age: {$gt: 30}},
          order: {age: 'desc'},
          limit: '2',
        });
        assert.deepStrictEqual(people, rows);
        assert.deepStrictEqual(sent(), {
          sql: 'SELECT * FROM `people` WHERE `age` > ? ORDER BY `age` DESC LIMIT 2',
          values: [30],
        });
      });

      it('selects every row without parameters', async () => {
        await atoms.getAtoms({});
        assert.deepStrictEqual(sent(), {
          sql: 'SELECT * FROM `people`',
          values: [],
        });
      });

      it('returns an empty array when the rows are not an array', async () => {
        respond([null, []]);
        assert.deepStrictEqual(await atoms.getAtoms({}), []);
      });

      it('rejects an invalid limit before querying', async () => {
        await assert.rejects(
          atoms.getAtoms({limit: '1; DROP TABLE people'}),
          /Invalid LIMIT/,
        );
        assert.equal(exe.mock.callCount(), 0);
      });
    });

    describe('putAtom', () => {
      it('inserts the columns of the shape and returns the response', async () => {
        const response = [{affectedRows: 1, insertId: 7}, undefined];
        respond(response);
        const result = await atoms.putAtom({name: 'Ada', age: 36});
        assert.equal(result, response);
        assert.deepStrictEqual(sent(), {
          sql: 'INSERT INTO `people` (`name`, `age`) VALUES (?, ?)',
          values: ['Ada', 36],
        });
      });
    });

    describe('putAtoms', () => {
      it('inserts every shape with the same columns', async () => {
        await atoms.putAtoms([
          {name: 'Ada', age: 36},
          {name: 'Alan', age: 41},
        ]);
        assert.deepStrictEqual(sent(), {
          sql: 'INSERT INTO `people` (`name`, `age`) VALUES (?, ?), (?, ?)',
          values: ['Ada', 36, 'Alan', 41],
        });
      });

      it('uses the columns of every record, with DEFAULT where one is missing', async () => {
        await atoms.putAtoms([{name: 'Ada'}, {name: 'Alan', age: 41}, {age: 50}]);
        assert.deepStrictEqual(sent(), {
          sql: 'INSERT INTO `people` (`name`, `age`) VALUES (?, DEFAULT), (?, ?), (DEFAULT, ?)',
          values: ['Ada', 'Alan', 41, 50],
        });
      });

      it('rejects a record that is not an object without querying', async () => {
        await assert.rejects(() => atoms.putAtoms([{name: 'Ada'}, null as any]), /Invalid record at index 1/);
        assert.equal(exe.mock.callCount(), 0);
      });

      it('returns null and does not query for an empty array', async () => {
        assert.equal(await atoms.putAtoms([]), null);
        assert.equal(exe.mock.callCount(), 0);
      });

      it('returns null and does not query for a non-array', async () => {
        assert.equal(await atoms.putAtoms(undefined as any), null);
        assert.equal(exe.mock.callCount(), 0);
      });
    });

    describe('updateAtoms', () => {
      it('updates the given columns of the matching rows', async () => {
        await atoms.updateAtoms({age: 37}, {name: 'Ada'});
        assert.deepStrictEqual(sent(), {
          sql: 'UPDATE `people` SET `age` = ? WHERE `name` = ?',
          values: [37, 'Ada'],
        });
      });

      it('updates every row without where', async () => {
        await atoms.updateAtoms({age: 0});
        assert.deepStrictEqual(sent(), {
          sql: 'UPDATE `people` SET `age` = ?',
          values: [0],
        });
      });
    });

    describe('deleteAtoms', () => {
      it('deletes the matching rows and returns the response', async () => {
        const response = [{affectedRows: 2}, undefined];
        respond(response);
        assert.equal(await atoms.deleteAtoms({age: {$lt: 18}}), response);
        assert.deepStrictEqual(sent(), {
          sql: 'DELETE FROM `people` WHERE `age` < ?',
          values: [18],
        });
      });
    });

    it('propagates the errors of the database client', async () => {
      exe.mock.mockImplementation(async () => {
        throw new Error('connection lost');
      });
      await assert.rejects(atoms.getAtoms({}), /connection lost/);
    });
  });
}
