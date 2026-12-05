/**
 * Copies the decks saved on this computer (backend/data/users/*.json) into the
 * database in DATABASE_URL, under the same private keys. Keys already in the
 * database are left alone, so running it twice is safe.
 *
 *   $env:DATABASE_URL="postgresql://..."; npm run upload-data
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isUserId, PgBackend } from "./db.js";
import type { Database } from "./types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data"), "users");
const url = process.env.DATABASE_URL?.trim();

if (!url) {
  console.error('Set DATABASE_URL first, for example:\n  $env:DATABASE_URL="postgresql://..."; npm run upload-data');
  process.exit(1);
}

const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".json") && isUserId(f.slice(0, -5)));
if (files.length === 0) {
  console.log(`No saved decks found in ${dir}. Nothing to upload.`);
  process.exit(0);
}

const db = await new PgBackend(url).init();
let added = 0;
for (const f of files) {
  const id = f.slice(0, -5);
  const data = JSON.parse(await readFile(path.join(dir, f), "utf8")) as Database;
  const decks = `${data.decks.length} ${data.decks.length === 1 ? "deck" : "decks"}`;
  if (await db.insertIfMissing(id, data)) {
    added++;
    console.log(`Uploaded ${id} (${decks})`);
  } else {
    console.log(`Skipped ${id}: this key is already in the database`);
  }
}
await db.pool.end();
console.log(`Done: ${added} of ${files.length} uploaded. Open the deployed site, go to "Your data" and paste your key to see them.`);
