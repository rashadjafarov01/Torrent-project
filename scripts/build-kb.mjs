#!/usr/bin/env node
/**
 * scripts/build-kb.mjs
 * ------------------------------------------------------------------
 * Brauzerdə işləyən AI mühərriki (public/js/ai_engine.js) üçün
 * yüngül bilik bazası faylını yaradır:
 *
 *   public/kb.json       (tam, ~3.7 MB — arxiv/mənbə)
 *        ↓
 *   public/kb-lite.json  (yalnız aktiv qeydlər + istifadə olunan sahələr, ~370 KB)
 *
 * Nəticə: çatbot ilk sualı göndərərkən 10 dəfə az məlumat yüklənir.
 * `kb.json` silinmir — tam baza olaraq qalır.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLite, inspectKnowledge } from './kb-quality.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');
const SRC = resolve(PUBLIC_DIR, 'kb.json');
const OUT = resolve(PUBLIC_DIR, 'kb-lite.json');



if (!existsSync(SRC)) {
  console.error('[build-kb] XƏTA: public/kb.json tapılmadı.');
  process.exit(1);
}

let items;
try {
  items = JSON.parse(readFileSync(SRC, 'utf8'));
} catch (err) {
  console.error(`[build-kb] XƏTA: kb.json oxunmadı — ${err.message}`);
  process.exit(1);
}

if (!Array.isArray(items)) {
  console.error('[build-kb] XƏTA: kb.json massiv deyil.');
  process.exit(1);
}

const audit = inspectKnowledge(items);
const slim = buildLite(items);
if (audit.missingUrl || audit.missingProvenance) console.warn('[build-kb] Source metadata gaps:', JSON.stringify({missingUrl:audit.missingUrl,missingProvenance:audit.missingProvenance}));

// JSON.stringify — kesilməz, etibarlı UTF-8
writeFileSync(OUT, JSON.stringify(slim), 'utf8');

const srcKb = Math.round(readFileSync(SRC).length / 1024);
const outKb = Math.round(readFileSync(OUT).length / 1024);
console.log(`[build-kb] kb-lite.json yaradıldı: ${slim.length}/${items.length} aktiv qeyd, ${srcKb} KB → ${outKb} KB`);
