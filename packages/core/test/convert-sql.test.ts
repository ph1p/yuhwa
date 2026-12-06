import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromSql, isSql } from '../src/convert/sql.ts';
import { render } from '../src/index.ts';

/** converts, checks the result renders without errors, and returns it */
function convert(sql: string) {
  const result = fromSql(sql);
  const errors = render(result.source).diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  assert.deepEqual(errors, [], result.source);
  return result;
}

test('sql: pg_dump schema with keys added by ALTER TABLE', () => {
  const result = convert(`--
-- PostgreSQL database dump
--
SET statement_timeout = 0;
SELECT pg_catalog.set_config('search_path', '', false);
CREATE FUNCTION public.touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated := now(); -- CREATE TABLE inside a body is not a table;
  RETURN NEW;
END;
$$;
CREATE TABLE public.users (
    id bigint NOT NULL,
    email character varying(255) NOT NULL,
    tags text[],
    balance numeric(10, 2) DEFAULT 0.0,
    created timestamp with time zone DEFAULT now()
);
CREATE TABLE public.orders (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    note text
);
CREATE SEQUENCE public.users_id_seq START WITH 1;
ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
CREATE INDEX orders_user ON public.orders USING btree (user_id);
`);
  assert.deepEqual(result.warnings, []);
  assert.match(result.source, /^direction: right\n/);
  assert.match(result.source, /users "users" \{\n {2}\| PK \| id \| bigint \|\n/);
  assert.match(result.source, /\| email \| character varying\(255\) \|/);
  assert.match(result.source, /\| tags \| text\[\] \|/);
  assert.match(result.source, /\| balance \| numeric\(10, 2\) \|/);
  assert.match(result.source, /\| created \| timestamp with time zone \|/);
  assert.match(result.source, /\| FK \| user_id \| bigint \|/);
  assert.match(result.source, /orders -- users: "user_id" \[caption: "0\.\.n to 1"\]/);
  assert.doesNotMatch(result.source, /touch|users_id_seq|nope/);
});

test('sql: MySQL dump with backticks, KEY lines and table options', () => {
  const result = convert(`/*!40101 SET NAMES utf8 */;
DROP TABLE IF EXISTS \`posts\`;
CREATE TABLE \`authors\` (
  \`id\` int(11) unsigned NOT NULL AUTO_INCREMENT,
  \`name\` varchar(100) NOT NULL COMMENT 'display | name',
  \`status\` enum('active','gone') DEFAULT 'active',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE \`posts\` (
  \`id\` int(11) unsigned NOT NULL AUTO_INCREMENT,
  \`author_id\` int(11) unsigned DEFAULT NULL,
  \`slug\` varchar(80) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`slug_uq\` (\`slug\`),
  KEY \`author_ix\` (\`author_id\`),
  CONSTRAINT \`posts_fk\` FOREIGN KEY (\`author_id\`) REFERENCES \`authors\` (\`id\`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=42;
`);
  assert.deepEqual(result.warnings, []);
  assert.match(result.source, /\| PK \| id \| int\(11\) unsigned \|/);
  assert.match(result.source, /\| status \| enum\('active', 'gone'\) \|/);
  assert.match(result.source, /\| UK \| slug \| varchar\(80\) \|/);
  assert.doesNotMatch(result.source, /author_ix|slug_uq/);
  assert.match(result.source, /posts -- authors: "author_id" \[caption: "0\.\.n to 0\.\.1"\]/);
});

test('sql: SQLite with inline references and a composite primary key', () => {
  const result = convert(`PRAGMA foreign_keys = ON;
CREATE TABLE tag (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
CREATE TABLE note (id INTEGER PRIMARY KEY, body TEXT);
CREATE TABLE note_tag (
  note_id INTEGER NOT NULL REFERENCES note(id),
  tag_id INTEGER NOT NULL REFERENCES tag(id),
  PRIMARY KEY (note_id, tag_id)
);
`);
  assert.deepEqual(result.warnings, []);
  assert.match(result.source, /\| UK +\| name \| text \|/);
  assert.match(result.source, /\| PK, FK \| note_id \| integer \|/);
  assert.match(result.source, /\| PK, FK \| tag_id \| integer \|/);
  assert.match(result.source, /note_tag -- note: "note_id" \[caption: "0\.\.n to 1"\]/);
  assert.match(result.source, /note_tag -- tag: "tag_id" \[caption: "0\.\.n to 1"\]/);
});

test('sql: cardinality follows nullability and uniqueness', () => {
  const result = convert(`CREATE TABLE a (id int PRIMARY KEY);
CREATE TABLE b (
  id int PRIMARY KEY,
  required int NOT NULL REFERENCES a(id),
  optional int REFERENCES a(id),
  only_one int NOT NULL UNIQUE REFERENCES a(id),
  maybe_one int UNIQUE REFERENCES a(id),
  parent int REFERENCES b(id)
);
CREATE TABLE c (x int, y int, FOREIGN KEY (x, y) REFERENCES pair (x, y));
`);
  assert.match(result.source, /b -- a: required \[caption: "0\.\.n to 1"\]/);
  assert.match(result.source, /b -- a: optional \[caption: "0\.\.n to 0\.\.1"\]/);
  assert.match(result.source, /b -- a: "only_one" \[caption: "0\.\.1 to 1"\]/);
  assert.match(result.source, /b -- a: "maybe_one" \[caption: "0\.\.1 to 0\.\.1"\]/);
  assert.match(result.source, /b -- b: parent \[caption: "0\.\.n to 0\.\.1"\]/);
  // one edge for a composite key, and a card without body for the undefined table
  assert.match(result.source, /c -- pair: x, y \[caption: "0\.\.n to 0\.\.1"\]/);
  assert.match(result.source, /^pair "pair"$/m);
  assert.deepEqual(
    result.warnings.map((warning) => [warning.line, warning.message]),
    [[10, 'sql: table "pair" is referenced but not defined']],
  );
});

test('sql: schemas, quoted names and unreadable parts', () => {
  const result = convert(`CREATE TABLE [dbo].[Customer] ([Id] INT NOT NULL, CONSTRAINT pk PRIMARY KEY ([Id]));
CREATE TABLE IF NOT EXISTS sales."Order Line" ("Id" int, "customer" int REFERENCES dbo.Customer ("Id"));
CREATE TABLE copy AS SELECT * FROM sales."Order Line";
CREATE TEMPORARY TABLE scratch (
  ok int,
  CONSTRAINT broken PRIMARY KEY
);
`);
  assert.match(result.source, /^Customer "Customer" \{$/m);
  assert.match(result.source, /^sales_Order_Line "sales\.Order Line" \{$/m);
  assert.match(result.source, /sales_Order_Line -- Customer: customer \[caption: "0\.\.n to 0\.\.1"\]/);
  assert.deepEqual(
    result.warnings.map((warning) => [warning.line, warning.message]),
    [
      [3, 'sql: could not read the columns of table "copy"'],
      [6, 'sql: could not read the primary key of table "scratch"'],
    ],
  );
});

test('sql: title, direction and never throwing', () => {
  const result = fromSql('CREATE TABLE t (id int);', { title: 'Schema', direction: 'down' });
  assert.match(result.source, /^title: Schema\ndirection: down\n\nt "t" \{\n {2}\| {2}\| id \| int \|\n\}\n$/);
  for (const bad of ['CREATE TABLE', 'CREATE TABLE (', "CREATE TABLE t ('", 'ALTER TABLE t ADD FOREIGN KEY', '((((;']) {
    assert.doesNotThrow(() => fromSql(bad), bad);
  }
});

test('sql: isSql', () => {
  assert.equal(isSql('-- schema\n/* x */\nCREATE TABLE t (id int);'), true);
  assert.equal(isSql('SET NAMES utf8;\ncreate table t (id int);'), true);
  assert.equal(isSql('BEGIN;\nCREATE TABLE t (id int);\nCOMMIT;'), true);
  assert.equal(isSql('SELECT 1;'), false);
  assert.equal(isSql('a -> b: create table'), false);
  assert.equal(isSql('direction: right\n\ncreate "CREATE TABLE"\n'), false);
  assert.equal(isSql('erDiagram\n  CUSTOMER ||--o{ ORDER : places\n'), false);
  assert.equal(isSql('flowchart LR\n  A[CREATE TABLE] --> B\n'), false);
});
