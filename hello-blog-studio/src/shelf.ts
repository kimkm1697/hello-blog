import { DurableObject } from "cloudflare:workers";
import { base64url } from "jose";

type Entry = { name: string; rev: number; op: string; updated: number; removed: number };
const block = 512 * 1024;
// One SQLite namespace per authenticated author. Never accept an owner name from the client.
export class DraftShelf extends DurableObject {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const sql = ctx.storage.sql;
		sql.exec(
			"CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, rev INTEGER, op TEXT, updated INTEGER, removed INTEGER, refs TEXT)",
		);
		sql.exec(
			"CREATE TABLE IF NOT EXISTS parts(name TEXT, part INTEGER, bytes BLOB, PRIMARY KEY(name,part))",
		);
		sql.exec("CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, value TEXT)");
		if (!sql.exec("SELECT 1 FROM settings WHERE id=1").toArray().length) {
			sql.exec(
				"INSERT INTO settings VALUES(1,?)",
				base64url.encode(crypto.getRandomValues(new Uint8Array(32))),
			);
		}
	}
	list() {
		const sql = this.ctx.storage.sql;
		const { value } = sql.exec<{ value: string }>("SELECT value FROM settings WHERE id=1").one();
		return {
			key: value,
			items: sql
				.exec<Entry>(
					"SELECT name,rev,op,updated,removed FROM files WHERE name GLOB 'drafts/*' ORDER BY updated DESC",
				)
				.toArray(),
		};
	}
	revision(name: string) {
		return (
			this.ctx.storage.sql
				.exec<{ rev: number }>("SELECT rev FROM files WHERE name=?", name)
				.toArray()[0]?.rev ?? 0
		);
	}
	read(name: string) {
		const sql = this.ctx.storage.sql;
		const row = sql
			.exec<{ rev: number }>("SELECT rev FROM files WHERE name=? AND removed=0", name)
			.toArray()[0];
		if (!row) {
			return null;
		}
		const parts = sql
			.exec<{ bytes: ArrayBuffer }>("SELECT bytes FROM parts WHERE name=? ORDER BY part", name)
			.toArray();
		const data = new Uint8Array(parts.reduce((n, p) => n + p.bytes.byteLength, 0));
		for (const [index, p] of parts.entries()) {
			data.set(new Uint8Array(p.bytes), index * block);
		}
		return { data: data.buffer, rev: row.rev };
	}
	write(name: string, base: number, op: string, data: ArrayBuffer, refs: Array<string>) {
		const sql = this.ctx.storage.sql;
		return this.ctx.storage.transactionSync(() => {
			const old = sql
				.exec<Entry>("SELECT name,rev,op,updated,removed FROM files WHERE name=?", name)
				.toArray()[0];
			if (old?.op === op) {
				return { status: 200, rev: old.rev };
			}
			if ((old?.rev ?? 0) !== base || (old && name.startsWith("media/"))) {
				return { status: 409, rev: old?.rev ?? 0 };
			}
			if (data.byteLength && sql.databaseSize > 850_000_000) {
				return { status: 507, rev: base };
			}
			for (const ref of refs) {
				if (
					!sql.exec("SELECT 1 FROM files WHERE name=? AND removed=0", "media/" + ref).toArray()
						.length
				) {
					return { status: 422, rev: base };
				}
			}
			const now = Date.now();
			// Delete only abandoned private media, with grace for other tabs and interrupted uploads.
			if (name.startsWith("media/") || !data.byteLength) {
				const stale = sql
					.exec<{ name: string }>(
						`SELECT m.name FROM files m WHERE m.name GLOB 'media/*' AND m.updated<?
 AND NOT EXISTS(SELECT 1 FROM files d WHERE d.name GLOB 'drafts/*' AND instr(d.refs,substr(m.name,7))>0) LIMIT 20`,
						now - 14 * 86_400_000,
					)
					.toArray();
				for (const item of stale) {
					if (refs.includes(item.name.slice(6))) {
						continue;
					}
					sql.exec("DELETE FROM parts WHERE name=?", item.name);
					sql.exec("DELETE FROM files WHERE name=?", item.name);
				}
			}
			sql.exec(
				"INSERT OR REPLACE INTO files VALUES (?,?,?,?,?,?)",
				name,
				base + 1,
				op,
				now,
				data.byteLength ? 0 : 1,
				refs.join(","),
			);
			sql.exec("DELETE FROM parts WHERE name=?", name);
			for (let pos = 0; pos < data.byteLength; pos += block) {
				sql.exec(
					"INSERT INTO parts VALUES(?,?,?)",
					name,
					pos / block,
					data.slice(pos, pos + block),
				);
			}
			return { status: 200, rev: base + 1 };
		});
	}
}
