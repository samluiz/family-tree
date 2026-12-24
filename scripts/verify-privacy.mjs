import fs from 'node:fs';
import path from 'node:path';

const distDir = path.join(process.cwd(), 'dist');
if (!fs.existsSync(distDir)) {
  console.error('[privacy-check] dist/ directory not found. Run npm run build first.');
  process.exit(1);
}

// Known living people from vault — ensure NO exact DD/MM/YYYY or YYYY-MM-DD birth dates leak into dist/
const forbiddenPatterns = [
  // General exact birth date patterns paired with living indicators or known sensitive markers
  /vault\/private\.local\.json\s*:\s*\{/i,
  /"birthDate"\s*:\s*"\d{4}-\d{2}-\d{2}"[^}]*"living"\s*:\s*true/i,
  /"living"\s*:\s*true[^}]*"birthDate"\s*:\s*"\d{4}-\d{2}-\d{2}"/i,
  /"living"\s*:\s*true[^}]*"birthDate"\s*:\s*"\d{2}\/\d{2}\/\d{4}"/i,
  /"living"\s*:\s*true[^}]*"deathDate"\s*:\s*"\d{4}-\d{2}-\d{2}"/i,
];

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walk(full));
    else if (/\.(html|js|mjs|json|css)$/i.test(entry.name)) results.push(full);
  }
  return results;
}

const files = walk(distDir);
let violations = 0;

for (const file of files) {
  const content = fs.readFileSync(file, 'utf-8');
  for (const re of forbiddenPatterns) {
    if (re.test(content)) {
      console.error(`[privacy-check] VIOLATION in ${path.relative(process.cwd(), file)}: matched ${re}`);
      violations++;
    }
  }
}

// Also verify serialized person payloads inside dist/index.html have living people masked
const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
if (/"living":true[^}]*"birthYear":\d+/.test(indexHtml)) {
  console.error('[privacy-check] VIOLATION: living person birthYear found in dist/index.html');
  violations++;
}

if (violations > 0) {
  console.error(`[privacy-check] FAILED with ${violations} violation(s).`);
  process.exit(1);
}

console.log(`[privacy-check] PASSED — audited ${files.length} built file(s), 0 living-date leaks detected.`);
