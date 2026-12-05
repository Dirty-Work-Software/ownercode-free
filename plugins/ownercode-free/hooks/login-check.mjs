// The login gate checks of the session-start self-check (self-check.mjs), on their own so the
// tests can run them on made-up projects (guards.test.mjs, gateCases).
//
// Each check stands in for a behaviour: the login check must see the same path as the router.
// A regex on one file is a weak stand-in, so a check reads functions/_middleware.ts together with
// the files it imports, one level deep (the advice in each note says to put the fix in a helper,
// such as gatePath in functions/lib/gate.ts). And a check passes when the project's own test for
// that behaviour exists, because a test that runs the behaviour beats any reading of the code.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

export const TESTS = {
  spelling: 'signed out: every spelling of a private path is refused',
  noDb: 'no database binding',
  fresh: 'a session in use gets a fresh cookie',
};

// The relative imports of one file, resolved the way the bundler does, one level only.
export function importedFiles(file, text) {
  const out = [];
  for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)\b[^'"]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[\s;])import\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const spec = m[1] || m[2];
    const base = resolve(dirname(file), spec);
    const found = [base, `${base}.ts`, `${base}.js`, `${base}.mts`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.js')]
      .find((p) => { try { return statSync(p).isFile(); } catch { return false; } });
    if (found && !out.includes(found)) out.push(found);
  }
  return out;
}

// The text of every test file under tests/ (no node_modules), up to a few megabytes.
function testText(project) {
  const parts = [];
  let total = 0;
  const walk = (dir, depth) => {
    if (depth > 6 || total > 4e6) return;
    let names = [];
    try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (d.name === 'node_modules' || d.name.startsWith('.')) continue;
      const p = join(dir, d.name);
      if (d.isDirectory()) walk(p, depth + 1);
      else if (/\.(m?[jt]sx?)$/.test(d.name)) { try { const t = readFileSync(p, 'utf8'); total += t.length; parts.push(t); } catch {} }
    }
  };
  walk(join(project, 'tests'), 0);
  return parts.join('\n');
}

// The notes for one project. Empty when the project has no login gate, or every check passes.
export function gateNotes(project) {
  const middleware = join(project, 'functions', '_middleware.ts');
  if (!existsSync(middleware)) return [];
  let own = '';
  try { own = readFileSync(middleware, 'utf8'); } catch { return []; }
  const files = [own, ...importedFiles(middleware, own).map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } })];
  const gate = files.join('\n');
  if (!/getSession/.test(gate)) return [];
  // A test counts only as a live call, test('<name>' or it('<name>', on a line that is not a
  // comment: a skipped test (test.skip, test.todo), a comment or a mention elsewhere proves nothing.
  let tests = null;
  const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tested = (name) => new RegExp(`^(?![ \\t]*(?://|\\*))[^\\n]*?(?:^|[^.\\w$])(?:test|it)\\s*\\(\\s*['"\`]${escape(name)}`, 'm').test(tests ??= testText(project));
  const notes = [];
  const fix = 'Fix it, then report it in your closing message.';
  const where = 'functions/_middleware.ts (with the files it imports)';

  // The router finds functions/api/jobs.ts for /API/jobs too, so a login check on the path as
  // typed lets anyone read the customers. Two more ways the check and the router can see
  // different paths: a check that decodes %2F and then resolves "..", or one that never refuses
  // %2f, %5c and %2e.
  // The encoded-path test reads the files that lower-case, so a .pop() in some other imported
  // file is not taken for the gate's. Every file that decodes and lower-cases a path must refuse
  // %2f, %5c and %2e and must not resolve "..": one safe helper does not excuse a second, unsafe
  // decoder (the middleware's own, say). With no decoder, one lower-casing file must refuse them.
  const lowering = files.filter((t) => /toLowerCase\(\)/.test(t));
  const safe = (t) => /2f\|5c\|2e/i.test(t) && !/\.pop\(\)/.test(t);
  const decoders = lowering.filter((t) => /decodeURI(?:Component)?\(/.test(t));
  const refuses = decoders.length ? decoders.every(safe) : lowering.some(safe);
  if (!tested(TESTS.spelling)) {
    if (!lowering.length) {
      notes.push(`SECURITY: ${where} checks the login on the path exactly as typed. The router ignores upper and lower case, so a request to /API/... skips the check and anyone can read or change the customers. ${fix} Run the Ownercode update-ownercode skill, change the check to use gatePath as "Login (Better Auth)" in docs/astro-cloudflare-conventions.md shows, add its smoke test "${TESTS.spelling}", and run pnpm run smoke. If the live site has this middleware, deploy the fix today and report it to the owner.`);
    } else if (!refuses) {
      notes.push(`SECURITY: ${where} decodes the path but does not refuse encoded slashes and dots (%2f, %5c, %2e), or it resolves "..". The router keeps ..%2Fauth%2Fx inside one segment, so /api/<route>/..%2Fauth%2Fx can reach a private route with no sign-in. ${fix} Run the Ownercode update-ownercode skill, copy gatePath from "Login (Better Auth)" in docs/astro-cloudflare-conventions.md, update the smoke test "${TESTS.spelling}", and run pnpm run smoke. If the live site has this middleware, deploy the fix today and report it to the owner.`);
    }
  }

  // A deploy with no database binding: without this guard, every private page and the quote form
  // crash the Worker (Cloudflare error 1101) instead of a plain 503.
  if (!/!\s*(?:[\w$]+\??\.)*env\??\.DB\b/.test(gate) && !tested(TESTS.noDb)) {
    notes.push(`${where} has no answer for a missing database binding, so a deploy without one crashes the Worker (error 1101) or loops to sign-in instead of a plain 503. ${fix} Take the check from the starter app's functions/_middleware.ts and its "${TESTS.noDb}" unit tests.`);
  }

  // Better Auth sends a new session cookie when it extends a session in use. A middleware that
  // drops it signs the owner out 7 days after sign-in, and it looks like a random logout.
  if (!/returnHeaders/.test(gate) && !tested(TESTS.fresh)) {
    notes.push(`${where} drops the new cookie Better Auth sends when it extends a session, so the owner is signed out 7 days after signing in, however often they use the app. ${fix} Run the Ownercode update-ownercode skill and change the login check as "Login (Better Auth)" in docs/astro-cloudflare-conventions.md shows (getSession with returnHeaders: true, and pass each Set-Cookie on). Add its smoke test "${TESTS.fresh}" and run pnpm run smoke.`);
  }
  return notes;
}
