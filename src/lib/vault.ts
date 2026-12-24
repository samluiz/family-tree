import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { z } from 'zod';

const BranchSchema = z.enum(['root', 'borges-leal', 'cardoso-rocha', 'rego', 'brito']);
const SideSchema = z.enum(['root', 'paternal', 'maternal']);
const ConfidenceSchema = z.enum(['provado', 'provavel', 'possivel', 'desconhecido']);

const PersonFrontmatterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shortName: z.string().min(1),
  nickname: z.string().optional(),
  generation: z.number().int().min(1).max(8),
  branch: BranchSchema,
  side: SideSchema,
  ahnentafel: z.number().int().min(1).max(255).optional(),
  living: z.boolean(),
  confidence: ConfidenceSchema,
  birthDate: z.string().optional(),
  birthYear: z.number().int().optional(),
  deathDate: z.string().optional(),
  deathYear: z.number().int().optional(),
  birthPlace: z.string().optional(),
  deathPlace: z.string().optional(),
  parents: z.array(z.string()).default([]),
  siblings: z.array(z.string()).default([]),
  spouses: z.array(z.string()).default([]),
  familySearchId: z.string().optional(),
  sources: z.array(z.string()).default([]),
  openQuestions: z.array(z.string()).default([]),
  collateralOf: z.string().optional(),
  relationLabel: z.string().optional(),
  tags: z.array(z.string()).default([]),
});

const SourceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: z.string().min(1),
  repository: z.string().min(1),
  date: z.string().min(1),
  confidence: ConfidenceSchema,
  reference: z.string().min(1),
  url: z.string().url().optional(),
  summary: z.string().min(1),
  notes: z.string().optional(),
  people: z.array(z.string()).default([]),
  places: z.array(z.string()).default([]),
});

const OpenQuestionSchema = z.object({
  id: z.string().min(1),
  priority: z.enum(['alta', 'media', 'baixa']),
  branch: BranchSchema,
  title: z.string().min(1),
  prompt: z.string().min(1),
  places: z.array(z.string()).default([]),
  relatedPeople: z.array(z.string()).default([]),
});

const UnresolvedPersonSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  branch: BranchSchema,
  confidence: ConfidenceSchema,
  estimatedGeneration: z.string().min(1),
  place: z.string().min(1),
  summary: z.string().min(1),
});

export type Branch = z.infer<typeof BranchSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type OpenQuestion = z.infer<typeof OpenQuestionSchema>;
export type UnresolvedPerson = z.infer<typeof UnresolvedPersonSchema>;

export interface PersonRecord extends z.infer<typeof PersonFrontmatterSchema> {
  notes: string;
  displayYears: string;
  privacyMasked: boolean;
}

export interface VaultData {
  people: PersonRecord[];
  peopleById: Record<string, PersonRecord>;
  ahnentafelMap: Record<number, PersonRecord>;
  sources: Source[];
  openQuestions: OpenQuestion[];
  unresolvedPersons: UnresolvedPerson[];
  privateBuild: boolean;
  stats: {
    totalPeople: number;
    ancestorsDirect: number;
    collaterals: number;
    livingCount: number;
    provado: number;
    provavel: number;
    possivel: number;
    openQuestionsCount: number;
    sourcesCount: number;
  };
}

export const BRANCH_META: Record<
  Exclude<Branch, 'root'>,
  {
    label: string;
    shortLabel: string;
    role: string;
    solid: string;
    light: string;
    accent: string;
    border: string;
  }
> = {
  'borges-leal': {
    label: 'Borges Leal',
    shortLabel: 'Borges Leal',
    role: 'Avô paterno',
    solid: '#D9C29C',
    light: '#EFE5D3',
    accent: '#9C7B48',
    border: '#B89A6A',
  },
  'cardoso-rocha': {
    label: 'Cardoso Rocha',
    shortLabel: 'Cardoso Rocha',
    role: 'Avó paterna',
    solid: '#AEC2D1',
    light: '#DCE5EB',
    accent: '#5C788E',
    border: '#7C98AD',
  },
  rego: {
    label: 'Rêgo',
    shortLabel: 'Rêgo',
    role: 'Avô materno',
    solid: '#AEC2B2',
    light: '#DCE6DE',
    accent: '#5A7860',
    border: '#7E9B84',
  },
  brito: {
    label: 'Brito',
    shortLabel: 'Brito',
    role: 'Avó materna',
    solid: '#D6B0AC',
    light: '#ECDAD8',
    accent: '#95645F',
    border: '#BA8B86',
  },
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  provado: 'Provado',
  provavel: 'Provável',
  possivel: 'Possível (pista)',
  desconhecido: 'Falta descobrir',
};

export const GENERATION_LABELS: Record<number, string> = {
  1: 'raiz',
  2: 'pais',
  3: 'avós',
  4: 'bisavós',
  5: 'trisavós',
  6: 'tetravós',
  7: 'pentavós',
  8: 'hexavós',
};

export function formatShortDate(date?: string, year?: number): string {
  if (!date && !year) return '';
  if (date && date.startsWith('~')) return date;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-');
    return `${d}/${m}/${y}`;
  }
  return date ?? String(year ?? '');
}

export function formatYears(birthDate?: string, deathDate?: string, birthYear?: number, deathYear?: number, living?: boolean, privateBuild?: boolean): string {
  if (living && !privateBuild) return 'vivo';
  const b = birthDate ? (birthDate.startsWith('~') ? birthDate : birthDate.slice(0, 4)) : birthYear ? String(birthYear) : '';
  const d = deathDate ? (deathDate.startsWith('~') ? deathDate : deathDate.slice(0, 4)) : deathYear ? String(deathYear) : '';
  if (b && d) return `${b}–${d}`;
  if (b && living) return `n. ${b}`;
  if (b) return `n. ${b}`;
  if (d) return `f. ${d}`;
  return '';
}

function branchForAhnentafel(ahn: number): Branch {
  if (ahn === 1) return 'root';
  let cur = ahn;
  while (cur >= 8) cur = Math.floor(cur / 2);
  if (cur === 2) return 'borges-leal';
  if (cur === 3) return 'rego';
  if (cur === 4) return 'borges-leal';
  if (cur === 5) return 'cardoso-rocha';
  if (cur === 6) return 'rego';
  return 'brito';
}

export function getRelationshipLabel(ahn: number): string {
  if (ahn === 1) return 'Raiz (Ego)';
  if (ahn === 2) return 'Pai';
  if (ahn === 3) return 'Mãe';
  if (ahn === 4) return 'Avô paterno';
  if (ahn === 5) return 'Avó paterna';
  if (ahn === 6) return 'Avô materno';
  if (ahn === 7) return 'Avó materna';
  const gen = Math.floor(Math.log2(ahn)) + 1;
  const side = ahn < Math.pow(2, gen - 1) + Math.pow(2, gen - 2) ? 'paterno' : 'materno';
  const male = ahn % 2 === 0;
  const genName: Record<number, string> = {
    4: male ? 'Bisavô' : 'Bisavó',
    5: male ? 'Trisavô' : 'Trisavó',
    6: male ? 'Tetravô' : 'Tetravó',
    7: male ? 'Pentavô' : 'Pentavó',
    8: male ? 'Hexavô' : 'Hexavó',
  };
  return `${genName[gen] ?? 'Ancestral'} (${side})`;
}

export function getBranchForPosition(ahn: number): Branch {
  return branchForAhnentafel(ahn);
}

let cachedVault: VaultData | null = null;

export function loadVault(): VaultData {
  if (cachedVault) return cachedVault;

  const rootDir = process.cwd();
  const vaultDir = path.join(rootDir, 'vault');
  const peopleDir = path.join(vaultDir, 'people');
  const privateBuild = process.env.PRIVATE_BUILD === 'true';

  // Optional local private overrides (gitignored) — ONLY read when PRIVATE_BUILD=true
  let privateOverrides: Record<string, Partial<z.infer<typeof PersonFrontmatterSchema>>> = {};
  if (privateBuild) {
    const overridePath = path.join(vaultDir, 'private.local.json');
    if (fs.existsSync(overridePath)) {
      privateOverrides = JSON.parse(fs.readFileSync(overridePath, 'utf-8'));
    }
  }

  const files = fs
    .readdirSync(peopleDir)
    .filter((f) => f.endsWith('.md'))
    .sort();

  const people: PersonRecord[] = files.map((file) => {
    const raw = fs.readFileSync(path.join(peopleDir, file), 'utf-8');
    const parsed = matter(raw);
    const base = PersonFrontmatterSchema.parse(parsed.data);
    const override = privateBuild ? privateOverrides[base.id] ?? {} : {};
    const merged = { ...base, ...override };

    const isMasked = merged.living && !privateBuild;
    const birthDate = isMasked ? undefined : merged.birthDate;
    const deathDate = isMasked ? undefined : merged.deathDate;
    const birthYear = isMasked ? undefined : merged.birthYear;
    const deathYear = isMasked ? undefined : merged.deathYear;

    // Strip any private-note callouts in public builds
    const cleanedNotes = isMasked
      ? parsed.content.trim().replace(/\n*> \*\*Privacidade:\*\*[\s\S]*$/m, '').trim()
      : parsed.content.trim();

    return {
      ...merged,
      birthDate,
      deathDate,
      birthYear,
      deathYear,
      birthPlace: isMasked && merged.birthPlace ? 'Piauí (privado)' : merged.birthPlace,
      deathPlace: isMasked ? undefined : merged.deathPlace,
      notes: cleanedNotes,
      displayYears: formatYears(birthDate, deathDate, birthYear, deathYear, merged.living, privateBuild),
      privacyMasked: isMasked,
    };
  });

  // Restore Teresina/PI for living people on public build? Prompt says:
  // "strip exact birthDate, exact deathDate, sensitive addresses/notes, and keep only safe display name + relationship + general state (Piauí)."
  // So keeping 'Piauí' strictly honors the Privacy Mode requirement!
  for (const p of people) {
    if (p.privacyMasked && p.birthPlace) {
      p.birthPlace = 'Piauí';
    }
  }

  const sourcesRaw = JSON.parse(fs.readFileSync(path.join(vaultDir, 'sources.json'), 'utf-8'));
  const sources = z.array(SourceSchema).parse(sourcesRaw);

  const unresolvedRaw = JSON.parse(fs.readFileSync(path.join(vaultDir, 'unresolved.json'), 'utf-8'));
  const unresolvedParsed = z
    .object({
      openQuestions: z.array(OpenQuestionSchema),
      unresolvedPersons: z.array(UnresolvedPersonSchema),
    })
    .parse(unresolvedRaw);

  const peopleById: Record<string, PersonRecord> = {};
  const ahnentafelMap: Record<number, PersonRecord> = {};
  for (const p of people) {
    peopleById[p.id] = p;
    if (p.ahnentafel) {
      ahnentafelMap[p.ahnentafel] = p;
    }
  }

  const direct = people.filter((p) => Boolean(p.ahnentafel));
  const stats = {
    totalPeople: people.length,
    ancestorsDirect: direct.length,
    collaterals: people.length - direct.length,
    livingCount: people.filter((p) => p.living).length,
    provado: people.filter((p) => p.confidence === 'provado').length,
    provavel: people.filter((p) => p.confidence === 'provavel').length,
    possivel: people.filter((p) => p.confidence === 'possivel').length,
    openQuestionsCount: unresolvedParsed.openQuestions.length,
    sourcesCount: sources.length,
  };

  cachedVault = {
    people,
    peopleById,
    ahnentafelMap,
    sources,
    openQuestions: unresolvedParsed.openQuestions,
    unresolvedPersons: unresolvedParsed.unresolvedPersons,
    privateBuild,
    stats,
  };

  return cachedVault;
}
