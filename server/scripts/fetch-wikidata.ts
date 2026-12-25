import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface CuratedEntry {
  qid: string;
  id: string;
  name: string;
  category: 'football' | 'hollywood';
  birthplace: {
    city: string;
    country: string;
    countryCode: string;
    lat: number;
    lng: number;
  };
  birthYear: number;
  difficultyTier: 1 | 2 | 3;
  surprise: boolean;
  funFact: { tr: string; en: string };
}

interface CommonsImageMeta {
  fileTitle: string;
  thumbUrl: string;
  sourceUrl: string;
  author: string;
  license: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const PORTRAITS_DIR = path.join(DATA_DIR, 'portraits');
const CURATED_PATH = path.join(DATA_DIR, 'curated-qids.json');
const OUTPUT_PATH = path.join(DATA_DIR, 'celebrities.json');

const USER_AGENT =
  'FaceGuessrDataBot/1.0 (https://github.com/faceguessr; educational birthplace trivia)';

const FREE_LICENSE_PATTERNS = [
  /public domain/i,
  /\bcc0\b/i,
  /\bcc[- ]by\b/i,
  /\bgfdl\b/i,
  /\bpd[- ]/i,
  /^pd$/i,
  /^attribution$/i,
  /\bogl\b/i,
];

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllowedLicense(licenseShort: string): boolean {
  if (!licenseShort) return false;
  if (/non[- ]?free|fair use|copyrighted|all rights reserved/i.test(licenseShort)) {
    return false;
  }
  return FREE_LICENSE_PATTERNS.some((re) => re.test(licenseShort));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url: string, retries = 3): Promise<any> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (res.ok) {
      return res.json();
    }
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const waitMs = 1500 * attempt;
      console.warn(`  [retry ${attempt}] HTTP ${res.status} for ${url.slice(0, 80)}... waiting ${waitMs}ms`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
}

async function fetchWikidataP18Map(qids: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const batchSize = 40;

  for (let i = 0; i < qids.length; i += batchSize) {
    const batch = qids.slice(i, i + batchSize);
    const url =
      `https://www.wikidata.org/w/api.php?action=wbgetentities` +
      `&ids=${encodeURIComponent(batch.join('|'))}` +
      `&props=claims&format=json`;
    const data = await fetchJsonWithRetry(url);
    const entities = data?.entities ?? {};

    for (const qid of batch) {
      const p18Claims = entities[qid]?.claims?.P18;
      if (Array.isArray(p18Claims) && p18Claims.length > 0) {
        // Prefer preferred rank if present
        const preferred = p18Claims.find((c: any) => c.rank === 'preferred') ?? p18Claims[0];
        const filename = preferred?.mainsnak?.datavalue?.value;
        if (typeof filename === 'string' && filename.trim()) {
          result.set(qid, filename.trim());
        }
      }
    }
    await sleep(300);
  }
  return result;
}

async function fetchCommonsMetadata(filenames: string[]): Promise<Map<string, CommonsImageMeta>> {
  const result = new Map<string, CommonsImageMeta>();
  const batchSize = 20;

  for (let i = 0; i < filenames.length; i += batchSize) {
    const batch = filenames.slice(i, i + batchSize);
    const titles = batch.map((f) => `File:${f.replace(/^File:/i, '')}`).join('|');
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query` +
      `&titles=${encodeURIComponent(titles)}` +
      `&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=480&format=json`;

    const data = await fetchJsonWithRetry(url);
    const normalizedMap = new Map<string, string>();
    for (const n of data?.query?.normalized ?? []) {
      normalizedMap.set(n.to, n.from);
    }

    const pages = Object.values<any>(data?.query?.pages ?? {});
    for (const page of pages) {
      if (page.missing || !Array.isArray(page.imageinfo) || page.imageinfo.length === 0) {
        continue;
      }
      const info = page.imageinfo[0];
      const ext = info.extmetadata ?? {};
      const license = stripHtml(ext.LicenseShortName?.value ?? ext.UsageTerms?.value ?? '');
      const author = stripHtml(ext.Artist?.value ?? ext.Credit?.value ?? 'Wikimedia Commons');
      const thumbUrl: string | undefined = info.thumburl || info.url;
      const sourceUrl: string =
        info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`;

      if (!thumbUrl || !isAllowedLicense(license)) {
        console.warn(`  [skip license] ${page.title} -> "${license}"`);
        continue;
      }

      const rawKey = (page.title as string).replace(/^File:/i, '');
      const meta: CommonsImageMeta = {
        fileTitle: page.title,
        thumbUrl,
        sourceUrl,
        author: author.slice(0, 120) || 'Wikimedia Commons',
        license,
      };
      result.set(rawKey.toLowerCase(), meta);
      result.set(rawKey.replace(/ /g, '_').toLowerCase(), meta);
      const original = normalizedMap.get(page.title);
      if (original) {
        const origKey = original.replace(/^File:/i, '');
        result.set(origKey.toLowerCase(), meta);
        result.set(origKey.replace(/ /g, '_').toLowerCase(), meta);
      }
    }
    await sleep(400);
  }
  return result;
}

async function downloadPortrait(url: string, targetPath: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
      });
      if (res.ok) {
        const ct = res.headers.get('content-type') ?? '';
        if (!ct.startsWith('image/')) {
          console.warn(`  [skip non-image] ${ct} from ${url}`);
          return false;
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1500) {
          console.warn(`  [skip tiny] ${buf.length}B from ${url}`);
          return false;
        }
        await fs.writeFile(targetPath, buf);
        return true;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await sleep(1200 * attempt);
        continue;
      }
      console.warn(`  [download HTTP ${res.status}] ${url}`);
      return false;
    } catch (err) {
      if (attempt < 3) {
        await sleep(1000 * attempt);
        continue;
      }
      console.warn(`  [download error] ${err}`);
      return false;
    }
  }
  return false;
}

async function resolveQidsByWikipediaTitle(entries: CuratedEntry[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const batchSize = 20;
  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    const titles = batch.map((e) => e.name).join('|');
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&redirects=1` +
      `&titles=${encodeURIComponent(titles)}&prop=pageprops&ppprop=wikibase_item&format=json`;
    try {
      const data = await fetchJsonWithRetry(url);
      const redirects = new Map<string, string>();
      for (const r of data?.query?.redirects ?? []) {
        redirects.set(r.from.toLowerCase(), r.to);
      }
      const normalized = new Map<string, string>();
      for (const n of data?.query?.normalized ?? []) {
        normalized.set(n.from.toLowerCase(), n.to);
      }
      const pages = Object.values<any>(data?.query?.pages ?? {});
      const titleToQid = new Map<string, string>();
      for (const page of pages) {
        const qid = page?.pageprops?.wikibase_item;
        if (typeof qid === 'string' && page?.title) {
          titleToQid.set(page.title.toLowerCase(), qid);
        }
      }
      for (const entry of batch) {
        let t = entry.name.toLowerCase();
        if (normalized.has(t)) t = normalized.get(t)!.toLowerCase();
        if (redirects.has(t)) t = redirects.get(t)!.toLowerCase();
        const qid = titleToQid.get(t);
        if (qid) result.set(entry.id, qid);
      }
    } catch (err) {
      console.warn(`  [wiki-title lookup warning] ${err}`);
    }
    await sleep(250);
  }
  return result;
}

async function main() {
  await fs.mkdir(PORTRAITS_DIR, { recursive: true });
  const curatedRaw = await fs.readFile(CURATED_PATH, 'utf-8');
  const curated: CuratedEntry[] = JSON.parse(curatedRaw);

  console.log(`Loaded ${curated.length} curated celebrities from curated-qids.json`);
  console.log('1) Fetching P18 image filenames from Wikidata...');
  let p18Map = await fetchWikidataP18Map(curated.map((c) => c.qid));
  console.log(`   Found ${p18Map.size}/${curated.length} P18 filenames.`);

  // Auto-correct any missing/mismatched QIDs using English Wikipedia page titles
  const missingEntries = curated.filter((c) => !p18Map.has(c.qid));
  if (missingEntries.length > 0) {
    console.log(`1b) Resolving exact QIDs via Wikipedia titles for ${missingEntries.length} missing entries...`);
    const resolved = await resolveQidsByWikipediaTitle(missingEntries);
    const updatedQids: string[] = [];
    for (const entry of missingEntries) {
      const exactQid = resolved.get(entry.id);
      if (exactQid && exactQid !== entry.qid) {
        console.log(`   [fix-qid] ${entry.name}: ${entry.qid} -> ${exactQid}`);
        entry.qid = exactQid;
        updatedQids.push(exactQid);
      } else if (exactQid) {
        updatedQids.push(exactQid);
      }
    }
    if (updatedQids.length > 0) {
      const extraP18 = await fetchWikidataP18Map(updatedQids);
      for (const [k, v] of extraP18) {
        p18Map.set(k, v);
      }
      await fs.writeFile(CURATED_PATH, JSON.stringify(curated, null, 2), 'utf-8');
      console.log(`   Total P18 filenames after title resolution: ${p18Map.size}/${curated.length}`);
    }
  }

  const allFilenames = Array.from(new Set(p18Map.values()));
  console.log('2) Fetching license & thumbnail metadata from Wikimedia Commons...');
  const commonsMap = await fetchCommonsMetadata(allFilenames);
  console.log(`   Verified free-licensed metadata for ${commonsMap.size / 2} lookup keys.`);

  const finalCelebrities: any[] = [];
  let downloadedCount = 0;
  let cachedCount = 0;
  let missingCount = 0;

  console.log('3) Downloading 480px portraits locally into data/portraits/ ...');
  for (const entry of curated) {
    const filename = p18Map.get(entry.qid);
    const meta =
      filename
        ? commonsMap.get(filename.toLowerCase()) ??
          commonsMap.get(filename.replace(/ /g, '_').toLowerCase())
        : undefined;

    const ext = meta?.thumbUrl?.toLowerCase().includes('.png') ? 'png' : 'jpg';
    const localFileName = `${entry.id}.${ext}`;
    const localFilePath = path.join(PORTRAITS_DIR, localFileName);

    // Check if already cached locally (any jpg/png)
    let hasLocal = false;
    let chosenFileName = localFileName;
    for (const candidateExt of ['jpg', 'png', 'webp']) {
      const candidate = path.join(PORTRAITS_DIR, `${entry.id}.${candidateExt}`);
      try {
        const stat = await fs.stat(candidate);
        if (stat.size > 1500) {
          hasLocal = true;
          chosenFileName = `${entry.id}.${candidateExt}`;
          cachedCount++;
          break;
        }
      } catch {
        // not cached
      }
    }

    if (!hasLocal && meta) {
      const ok = await downloadPortrait(meta.thumbUrl, localFilePath);
      if (ok) {
        hasLocal = true;
        chosenFileName = localFileName;
        downloadedCount++;
        console.log(`  [ok] ${entry.name} (${meta.license})`);
      } else {
        missingCount++;
        console.warn(`  [miss-dl] ${entry.name}`);
      }
      await sleep(220);
    } else if (!hasLocal) {
      missingCount++;
      console.warn(`  [no-free-img] ${entry.name} (qid=${entry.qid})`);
    }

    finalCelebrities.push({
      id: entry.id,
      wikidataId: entry.qid,
      name: entry.name,
      category: entry.category,
      birthplace: entry.birthplace,
      birthYear: entry.birthYear,
      difficultyTier: entry.difficultyTier,
      surprise: entry.surprise,
      funFact: entry.funFact,
      image: {
        portraitPath: hasLocal ? `/portraits/${chosenFileName}` : null,
        remoteFallbackUrl: meta?.thumbUrl ?? null,
        sourceUrl: meta?.sourceUrl ?? `https://www.wikidata.org/wiki/${entry.qid}`,
        author: meta?.author ?? 'Wikimedia Commons',
        license: meta?.license ?? 'Unverified',
        croppedHeadshot: true,
      },
      verified: true,
    });
  }

  await fs.writeFile(OUTPUT_PATH, JSON.stringify(finalCelebrities, null, 2), 'utf-8');
  console.log('\n=== Seed Summary ===');
  console.log(`Total celebrities saved: ${finalCelebrities.length}`);
  console.log(`Portraits downloaded now: ${downloadedCount}`);
  console.log(`Portraits already cached: ${cachedCount}`);
  console.log(`Missing portraits: ${missingCount}`);
  console.log(`Output: ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
