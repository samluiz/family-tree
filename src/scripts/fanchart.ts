import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';

interface PersonPayload {
  id: string;
  name: string;
  shortName: string;
  nickname?: string;
  generation: number;
  branch: 'root' | 'borges-leal' | 'cardoso-rocha' | 'rego' | 'brito';
  side: 'root' | 'paternal' | 'maternal';
  ahnentafel?: number;
  living: boolean;
  confidence: 'provado' | 'provavel' | 'possivel' | 'desconhecido';
  birthDate?: string;
  deathDate?: string;
  birthPlace?: string;
  deathPlace?: string;
  birthFormatted: string;
  deathFormatted: string;
  displayYears: string;
  privacyMasked: boolean;
  parents: string[];
  siblings: string[];
  spouses: string[];
  familySearchId?: string;
  sources: string[];
  openQuestions: string[];
  relationFull: string;
  branchLabel: string;
  notes: string;
}

interface SourcePayload {
  id: string;
  title: string;
  category: string;
  repository: string;
  date: string;
  reference: string;
  url?: string;
}

interface QuestionPayload {
  id: string;
  priority: 'alta' | 'media' | 'baixa';
  branch: string;
  title: string;
  prompt: string;
  places: string[];
  relatedPeople: string[];
}

interface ChartPayload {
  base: string;
  defaultRootId?: string;
  privateBuild: boolean;
  branchMeta: Record<
    string,
    { label: string; shortLabel: string; role: string; solid: string; light: string; accent: string; border: string }
  >;
  confidenceLabels: Record<string, string>;
  generationLabels: Record<number, string>;
  people: PersonPayload[];
  sourcesById: Record<string, SourcePayload>;
  questionsById: Record<string, QuestionPayload>;
  positionsMeta: Record<number, { branch: string; relation: string; generation: number }>;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

// Ring radii per generation (G1 center semicircle -> G8 outermost ring)
const RING_RADII: Array<[number, number]> = [
  [0, 0], // unused index 0
  [0, 86], // G1 root
  [86, 178], // G2 parents
  [178, 276], // G3 grandparents
  [276, 376], // G4 great-grandparents
  [376, 468], // G5 trisavós
  [468, 538], // G6 tetravós
  [538, 598], // G7 pentavós
  [598, 650], // G8 hexavós
];

function wedgePath(rIn: number, rOut: number, a0: number, a1: number): string {
  const cos0 = Math.cos(a0);
  const sin0 = Math.sin(a0);
  const cos1 = Math.cos(a1);
  const sin1 = Math.sin(a1);
  const x0Out = rOut * cos0;
  const y0Out = rOut * sin0;
  const x1Out = rOut * cos1;
  const y1Out = rOut * sin1;
  const large = a1 - a0 > Math.PI ? 1 : 0;

  if (rIn <= 0.1) {
    return `M ${x0Out.toFixed(2)} ${y0Out.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${x1Out.toFixed(2)} ${y1Out.toFixed(2)} L 0 0 Z`;
  }

  const x1In = rIn * cos1;
  const y1In = rIn * sin1;
  const x0In = rIn * cos0;
  const y0In = rIn * sin0;

  return [
    `M ${x0Out.toFixed(2)} ${y0Out.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
    `L ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${x0In.toFixed(2)} ${y0In.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrapShortName(name: string, maxChars: number): string[] {
  if (name.length <= maxChars) return [name];
  const words = name.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

function getBranchForAhn(ahn: number): 'root' | 'borges-leal' | 'cardoso-rocha' | 'rego' | 'brito' {
  if (ahn === 1) return 'root';
  let cur = ahn;
  while (cur >= 8) cur = Math.floor(cur / 2);
  if (cur === 2 || cur === 4) return 'borges-leal';
  if (cur === 5) return 'cardoso-rocha';
  if (cur === 3 || cur === 6) return 'rego';
  return 'brito';
}

function getRelativeRelationLabel(ahn: number): string {
  if (ahn === 1) return 'Raiz (pessoa central)';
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

function splitCenterName(name: string): [string, string] {
  const cleaned = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length <= 2) return [words[0] ?? cleaned, words[1] ?? ''];
  if (words.length === 3) return [`${words[0]} ${words[1]}`, words[2]];
  // Prefer keeping the first two tokens on line 1 when short enough
  const firstTwo = `${words[0]} ${words[1]}`;
  const rest = words.slice(2).join(' ');
  if (firstTwo.length <= 14 && rest.length <= 16) return [firstTwo, rest];
  if (words[0].length <= 12) return [words[0], words.slice(1).join(' ')];
  return [firstTwo, rest];
}

function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => false
    );
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Promise.resolve(ok);
  } catch {
    return Promise.resolve(false);
  }
}

export function initFanChart(): void {
  const dataEl = document.getElementById('vault-chart-data');
  const svgEl = document.getElementById('fan-chart-svg') as SVGSVGElement | null;
  const wrapEl = document.getElementById('fan-chart-wrap') as HTMLDivElement | null;
  if (!dataEl || !svgEl || !wrapEl) return;

  const data: ChartPayload = JSON.parse(dataEl.textContent || '{}');
  const peopleById = Object.fromEntries(data.people.map((p) => [p.id, p]));
  const defaultRootId =
    (data.defaultRootId && peopleById[data.defaultRootId] ? data.defaultRootId : null) ??
    data.people.find((p) => p.ahnentafel === 1)?.id ??
    data.people[0]?.id ??
    '';

  function buildAhnGraph(rootId: string): {
    ahnMap: Record<number, PersonPayload>;
    personAhn: Record<string, number>;
  } {
    const ahnMap: Record<number, PersonPayload> = {};
    const personAhn: Record<string, number> = {};
    const root = peopleById[rootId];
    if (!root) return { ahnMap, personAhn };

    const queue: Array<{ id: string; ahn: number }> = [{ id: rootId, ahn: 1 }];
    const visited = new Set<string>([rootId]);
    ahnMap[1] = root;
    personAhn[rootId] = 1;

    while (queue.length > 0) {
      const current = queue.shift()!;
      const person = peopleById[current.id];
      if (!person || current.ahn * 2 > 255) continue;
      const parents = person.parents ?? [];
      parents.slice(0, 2).forEach((parentId, idx) => {
        if (!parentId || !peopleById[parentId] || visited.has(parentId)) return;
        const parentAhn = current.ahn * 2 + idx;
        if (parentAhn > 255) return;
        visited.add(parentId);
        ahnMap[parentAhn] = peopleById[parentId];
        personAhn[parentId] = parentAhn;
        queue.push({ id: parentId, ahn: parentAhn });
      });
    }
    return { ahnMap, personAhn };
  }

  function getValidRootFromUrl(): string {
    const params = new URLSearchParams(window.location.search);
    const raiz = params.get('raiz');
    if (raiz && peopleById[raiz]) return raiz;
    return defaultRootId;
  }

  function buildRootUrl(personId: string): string {
    const url = new URL(window.location.href);
    url.searchParams.delete('person');
    if (personId === defaultRootId) {
      url.searchParams.delete('raiz');
    } else {
      url.searchParams.set('raiz', personId);
    }
    return url.toString();
  }

  function getRelativeRelation(person: PersonPayload): string {
    if (activeRootId === defaultRootId) {
      return person.relationFull;
    }
    const relAhn = activePersonAhn[person.id];
    if (relAhn) {
      return getRelativeRelationLabel(relAhn);
    }
    return `${person.relationFull} (ref. Samuel)`;
  }

  // Interactive state
  let activeRootId = getValidRootFromUrl();
  let { ahnMap: activeAhnMap, personAhn: activePersonAhn } = buildAhnGraph(activeRootId);
  let maxGenerations = 5;
  let showClues = true;
  let selectedAhn: number | null = null;
  let selectedPersonId: string | null = null;

  const rootChip = document.getElementById('root-chip') as HTMLDivElement | null;
  const rootChipName = document.getElementById('root-chip-name') as HTMLElement | null;
  const rootResetBtn = document.getElementById('root-reset-btn') as HTMLButtonElement | null;

  function syncRootUI() {
    const activeRoot = peopleById[activeRootId];
    const isDefault = activeRootId === defaultRootId;
    if (rootChip && rootChipName) {
      rootChip.hidden = isDefault;
      if (!isDefault && activeRoot) {
        rootChipName.textContent = activeRoot.shortName || activeRoot.name;
      }
    }
    if (activeRoot) {
      svgEl!.setAttribute('aria-label', `Leque genealógico de ${activeRoot.name}`);
    }
  }

  // Build SVG defs (diagonal hatch patterns for each branch)
  const defs = el('defs');
  for (const [key, meta] of Object.entries(data.branchMeta)) {
    const pattern = el('pattern', {
      id: `hatch-${key}`,
      width: 8,
      height: 8,
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)',
    });
    pattern.appendChild(el('rect', { width: 8, height: 8, fill: meta.light, 'fill-opacity': 0.7 }));
    pattern.appendChild(
      el('line', {
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 8,
        stroke: meta.accent,
        'stroke-width': 2.2,
        'stroke-opacity': 0.42,
      })
    );
    defs.appendChild(pattern);
  }
  svgEl.appendChild(defs);

  const gZoom = el('g', { id: 'fan-zoom-layer' });
  svgEl.appendChild(gZoom);

  // Setup d3-zoom (mouse drag, scroll wheel, touch pinch-to-zoom)
  const d3Svg = select(svgEl);
  const d3Layer = select(gZoom);

  const zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.35, 3.8])
    .on('zoom', (event) => {
      d3Layer.attr('transform', event.transform.toString());
    });

  d3Svg.call(zoomBehavior);

  function computeFitTransform(gen: number) {
    const rect = wrapEl!.getBoundingClientRect();
    const w = Math.max(rect.width, 320);
    const h = Math.max(rect.height, 420);
    const outerR = RING_RADII[gen][1];

    // Comfortable framing with room for title/controls and baseline labels
    const padX = w < 640 ? 22 : 68;
    const padTop = w < 640 ? 110 : 72;
    const padBottom = w < 640 ? 128 : 96;

    const availW = Math.max(w - padX * 2, 200);
    const availH = Math.max(h - padTop - padBottom, 200);
    const scale = Math.min(availW / (outerR * 2 + 24), availH / (outerR + 36), 1.38);

    const tx = w / 2;
    const ty = padTop + availH * 0.5 + (outerR * scale) * 0.5 - 6;
    return zoomIdentity.translate(tx, ty).scale(scale);
  }

  function animateLayerBriefly() {
    gZoom.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
    window.setTimeout(() => {
      gZoom.style.transition = '';
    }, 300);
  }

  function fitToView(gen = maxGenerations, animate = true) {
    const target = computeFitTransform(gen);
    if (animate) animateLayerBriefly();
    d3Svg.call(zoomBehavior.transform, target);
  }

  // Render fan chart SVG
  function renderChart() {
    while (gZoom.firstChild) gZoom.removeChild(gZoom.firstChild);

    // Subtle decorative baseline rule
    const outerR = RING_RADII[maxGenerations][1];
    gZoom.appendChild(
      el('line', {
        x1: -(outerR + 18),
        y1: 0,
        x2: outerR + 18,
        y2: 0,
        stroke: 'rgba(35,32,29,0.14)',
        'stroke-width': 1,
      })
    );

    // Side labels above outer edges (Paterno / Materno)
    if (maxGenerations >= 3) {
      const sideLabelStyle = {
        'font-family': 'var(--font-sans)',
        'font-size': 10,
        'font-weight': 500,
        'letter-spacing': '0.14em',
        fill: 'rgba(35,32,29,0.38)',
      };
      const leftLbl = el('text', {
        x: -(outerR * 0.62),
        y: 38,
        'text-anchor': 'middle',
        ...sideLabelStyle,
      });
      leftLbl.textContent = 'LADO PATERNO';
      gZoom.appendChild(leftLbl);

      const rightLbl = el('text', {
        x: outerR * 0.62,
        y: 38,
        'text-anchor': 'middle',
        ...sideLabelStyle,
      });
      rightLbl.textContent = 'LADO MATERNO';
      gZoom.appendChild(rightLbl);
    }

    // Draw concentric rings from outermost down to G1
    for (let g = maxGenerations; g >= 1; g--) {
      const [rIn, rOut] = RING_RADII[g];
      const slotCount = Math.pow(2, g - 1);
      const startAhn = slotCount;
      const span = Math.PI / slotCount;
      const pad = g >= 7 ? 0.002 : g >= 5 ? 0.003 : 0.004;

      for (let i = 0; i < slotCount; i++) {
        const ahn = startAhn + i;
        const person = activeAhnMap[ahn];
        const isDefaultRoot = activeRootId === defaultRootId;
        const posMeta = data.positionsMeta[ahn];
        const computedBranch = getBranchForAhn(ahn);
        const branch =
          g === 1
            ? 'root'
            : isDefaultRoot
              ? person
                ? person.branch
                : (posMeta?.branch ?? computedBranch)
              : computedBranch;
        const branchInfo = branch === 'root' ? null : data.branchMeta[branch];
        const relLabel = isDefaultRoot
          ? (person?.relationFull ?? posMeta?.relation ?? `Geração ${g}`)
          : getRelativeRelationLabel(ahn);

        // If "Ocultar pistas" is active, skip unknown wedges and possible leads (show blank placeholder line instead)
        const isUnknown = !person;
        const isClue = person?.confidence === 'possivel';
        if (!showClues && isUnknown) continue;

        const a0 = Math.PI + i * span + (g > 1 ? pad / 2 : 0);
        const a1 = Math.PI + (i + 1) * span - (g > 1 ? pad / 2 : 0);
        const midAngle = (a0 + a1) / 2;
        const rMid = (rIn + rOut) / 2;

        const group = el('g', {
          class: `wedge ${isUnknown ? 'wedge-empty' : 'wedge-person'}`,
          role: 'button',
          tabindex: person || g <= 5 ? '0' : '-1',
          'aria-label': person
            ? `${person.name}, ${relLabel}, ${data.confidenceLabels[person.confidence]}`
            : `Posição desconhecida: ${relLabel}`,
          'data-ahn': ahn,
        });

        // Determine fill & stroke by double-encoded confidence
        let fill = '#fffdf8';
        let stroke = 'rgba(35,32,29,0.18)';
        let strokeWidth = 1;
        let strokeDash = '';

        if (g === 1) {
          fill = '#fffdf8';
          stroke = 'rgba(35,32,29,0.28)';
          strokeWidth = 1.4;
        } else if (person && branchInfo) {
          if (person.confidence === 'provado') {
            fill = branchInfo.solid;
            stroke = branchInfo.border;
            strokeWidth = 1;
          } else if (person.confidence === 'provavel') {
            fill = branchInfo.light;
            stroke = branchInfo.border;
            strokeWidth = 0.9;
          } else if (isClue && showClues) {
            fill = `url(#hatch-${branch})`;
            stroke = branchInfo.accent;
            strokeWidth = 1;
            strokeDash = '4 3';
          } else {
            fill = '#f4f1e8';
            stroke = 'rgba(35,32,29,0.14)';
            strokeDash = '2 3';
          }
        } else if (isUnknown) {
          fill = 'rgba(255, 253, 248, 0.35)';
          stroke = g >= 7 ? 'rgba(35,32,29,0.11)' : 'rgba(35,32,29,0.19)';
          strokeWidth = g >= 7 ? 0.6 : 0.85;
          strokeDash = '3 3';
        }

        const isSelected = selectedAhn === ahn || (person && selectedPersonId === person.id);
        if (isSelected) {
          stroke = '#23201d';
          strokeWidth = 2.2;
          strokeDash = '';
        }

        const path = el('path', {
          d: wedgePath(rIn, rOut, a0, a1),
          fill,
          stroke,
          'stroke-width': strokeWidth,
          ...(strokeDash ? { 'stroke-dasharray': strokeDash } : {}),
          style: 'transition: fill-opacity 140ms ease, stroke 140ms ease;',
        });
        group.appendChild(path);

        // Typography inside wedge
        if (g === 1 && person) {
          const [line1, line2] = splitCenterName(person.name);
          const nameFontSize = line1.length > 14 ? 13 : 15;
          const nameTxt = el('text', {
            x: 0,
            y: line2 ? -38 : -29,
            'text-anchor': 'middle',
            'font-family': 'var(--font-serif)',
            'font-size': nameFontSize,
            'font-weight': 500,
            fill: '#23201d',
          });
          nameTxt.textContent = line1;
          group.appendChild(nameTxt);

          if (line2) {
            const subFontSize = line2.length > 16 ? 11 : 12.2;
            const subTxt = el('text', {
              x: 0,
              y: -21,
              'text-anchor': 'middle',
              'font-family': 'var(--font-serif)',
              'font-size': subFontSize,
              fill: '#4a433b',
            });
            subTxt.textContent = line2;
            group.appendChild(subTxt);
          }

          const metaTxt = el('text', {
            x: 0,
            y: -7,
            'text-anchor': 'middle',
            'font-family': 'var(--font-serif)',
            'font-style': 'italic',
            'font-size': 10.5,
            fill: '#787066',
          });
          const rootMeta =
            !person.privacyMasked && person.displayYears
              ? person.displayYears
              : person.birthPlace && person.birthPlace.toLowerCase().includes('piau')
                ? 'raiz · Piauí'
                : 'raiz';
          metaTxt.textContent = rootMeta;
          group.appendChild(metaTxt);
        } else if (person && (g === 2 || g === 3)) {
          // Tangent upright text (always upright!)
          const tx = rMid * Math.cos(midAngle);
          const ty = rMid * Math.sin(midAngle);
          const midDeg = (midAngle * 180) / Math.PI;
          const rot = midDeg - 270; // maps [180, 360] -> [-90, +90]

          const labelG = el('g', {
            transform: `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) rotate(${rot.toFixed(2)})`,
            'pointer-events': 'none',
          });

          const lines = wrapShortName(g === 2 ? person.shortName : person.shortName, g === 2 ? 17 : 15);
          const startY = lines.length === 2 ? -9 : -2;

          lines.forEach((line, idx) => {
            const t = el('text', {
              x: 0,
              y: startY + idx * 14,
              'text-anchor': 'middle',
              'font-family': 'var(--font-serif)',
              'font-size': g === 2 ? 14 : 12.5,
              'font-weight': 500,
              fill: '#23201d',
            });
            t.textContent = line;
            labelG.appendChild(t);
          });

          const yearLabel = person.nickname
            ? `“${person.nickname}”`
            : person.displayYears || (person.birthPlace ? 'Piauí' : '');
          if (yearLabel) {
            const yr = el('text', {
              x: 0,
              y: startY + lines.length * 14,
              'text-anchor': 'middle',
              'font-family': 'var(--font-serif)',
              'font-style': 'italic',
              'font-size': g === 2 ? 11.5 : 10.5,
              fill: '#4e463d',
            });
            yr.textContent = yearLabel;
            labelG.appendChild(yr);
          }

          group.appendChild(labelG);
        } else if (person && g >= 4 && g <= 6 && (showClues || !isClue)) {
          // Radial text — NEVER upside down!
          const tx = rMid * Math.cos(midAngle);
          const ty = rMid * Math.sin(midAngle);
          const midDeg = (midAngle * 180) / Math.PI;
          const isLeft = midDeg < 270;
          const rot = isLeft ? midDeg - 180 : midDeg - 360;

          const labelG = el('g', {
            transform: `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) rotate(${rot.toFixed(2)})`,
            'pointer-events': 'none',
          });

          const t = el('text', {
            x: 0,
            y: person.displayYears ? -2 : 3,
            'text-anchor': 'middle',
            'font-family': 'var(--font-serif)',
            'font-size': g === 4 ? 11.5 : 10.5,
            'font-weight': 500,
            fill: '#23201d',
          });
          t.textContent = person.shortName;
          labelG.appendChild(t);

          if (person.displayYears) {
            const yr = el('text', {
              x: 0,
              y: 10,
              'text-anchor': 'middle',
              'font-family': 'var(--font-serif)',
              'font-style': 'italic',
              'font-size': 9.5,
              fill: '#50483f',
            });
            yr.textContent = person.displayYears;
            labelG.appendChild(yr);
          }
          group.appendChild(labelG);
        } else if (isUnknown && g <= 5) {
          const tx = rMid * Math.cos(midAngle);
          const ty = rMid * Math.sin(midAngle);
          const q = el('text', {
            x: tx.toFixed(2),
            y: (ty + 4).toFixed(2),
            'text-anchor': 'middle',
            'font-family': 'var(--font-serif)',
            'font-size': g === 4 ? 13 : 11,
            fill: 'rgba(35,32,29,0.28)',
            'pointer-events': 'none',
          });
          q.textContent = '?';
          group.appendChild(q);
        }

        // Interaction handlers
        const handleOpen = () => {
          selectedAhn = ahn;
          selectedPersonId = person?.id ?? null;
          renderChart();
          if (person) {
            openPersonDrawer(person);
          } else {
            openUnknownDrawer(ahn, relLabel, branch);
          }
        };

        group.addEventListener('click', (e) => {
          e.stopPropagation();
          handleOpen();
        });

        group.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpen();
          }
        });

        group.addEventListener('mouseenter', () => {
          if (!isSelected && (person || g <= 5)) {
            path.setAttribute('stroke', '#23201d');
            path.setAttribute('stroke-width', '1.6');
          }
        });
        group.addEventListener('mouseleave', () => {
          if (!isSelected) {
            path.setAttribute('stroke', stroke);
            path.setAttribute('stroke-width', String(strokeWidth));
          }
        });

        gZoom.appendChild(group);
      }

      // Baseline generation micro-labels along left & right edges
      if (g >= 2) {
        const labelR = (rIn + rOut) / 2;
        const genText = data.generationLabels[g] ?? `G${g}`;
        const style = {
          'font-family': 'var(--font-sans)',
          'font-size': g >= 6 ? 8.5 : 9.5,
          'font-weight': 500,
          fill: 'rgba(35,32,29,0.44)',
          'text-anchor': 'middle',
          'pointer-events': 'none',
        };
        const tL = el('text', { x: -labelR, y: 16, ...style });
        tL.textContent = genText;
        gZoom.appendChild(tL);

        const tR = el('text', { x: labelR, y: 16, ...style });
        tR.textContent = genText;
        gZoom.appendChild(tR);
      }
    }
  }

  // Drawer / Bottom Sheet logic
  const drawer = document.getElementById('person-drawer') as HTMLElement | null;
  const backdrop = document.getElementById('drawer-backdrop') as HTMLDivElement | null;
  const drawerMetaTop = document.getElementById('drawer-meta-top') as HTMLDivElement | null;
  const drawerContent = document.getElementById('drawer-content') as HTMLDivElement | null;
  const drawerClose = document.getElementById('drawer-close') as HTMLButtonElement | null;

  function showDrawer() {
    if (!drawer || !backdrop) return;
    drawer.hidden = false;
    backdrop.hidden = false;
    requestAnimationFrame(() => {
      drawer.classList.add('open');
      backdrop.classList.add('open');
    });
  }

  function closeDrawer() {
    if (!drawer || !backdrop) return;
    drawer.classList.remove('open');
    backdrop.classList.remove('open');
    selectedAhn = null;
    selectedPersonId = null;
    renderChart();
    window.setTimeout(() => {
      drawer.hidden = true;
      backdrop.hidden = true;
    }, 240);
  }

  function setRoot(rootId: string, options: { pushHistory?: boolean; fit?: boolean; closeDrawerAfter?: boolean } = {}) {
    const validId = peopleById[rootId] ? rootId : defaultRootId;
    if (options.pushHistory !== false) {
      const nextUrl = buildRootUrl(validId);
      if (nextUrl !== window.location.href) {
        window.history.pushState({ raiz: validId }, '', nextUrl);
      }
    }
    activeRootId = validId;
    const graph = buildAhnGraph(activeRootId);
    activeAhnMap = graph.ahnMap;
    activePersonAhn = graph.personAhn;
    selectedAhn = null;
    selectedPersonId = null;
    syncRootUI();
    renderChart();
    if (options.closeDrawerAfter && drawer && !drawer.hidden) {
      closeDrawer();
    }
    if (options.fit !== false) {
      fitToView(maxGenerations, true);
    }
  }

  rootResetBtn?.addEventListener('click', () => {
    setRoot(defaultRootId, { pushHistory: true, fit: true, closeDrawerAfter: true });
  });

  function openPersonDrawer(person: PersonPayload) {
    if (!drawerMetaTop || !drawerContent) return;

    const relAhn = activePersonAhn[person.id];
    const relGen = relAhn ? Math.floor(Math.log2(relAhn)) + 1 : person.generation;
    const relText = getRelativeRelation(person);
    const isActiveRoot = person.id === activeRootId;

    drawerMetaTop.innerHTML = `
      <span class="badge-confidence ${person.confidence}">${escapeHtml(data.confidenceLabels[person.confidence])}</span>
      <span class="badge-confidence">G${relGen}</span>
      ${
        person.branch !== 'root'
          ? `<span class="badge-confidence"><i class="branch-dot ${person.branch}"></i>${escapeHtml(person.branchLabel)}</span>`
          : ''
      }
    `;

    const parents = person.parents.map((id) => peopleById[id]).filter(Boolean);
    const siblings = person.siblings.map((id) => peopleById[id]).filter(Boolean);
    const spouses = (person.spouses ?? []).map((id) => peopleById[id]).filter(Boolean);
    const sources = person.sources.map((id) => data.sourcesById[id]).filter(Boolean);
    const questions = person.openQuestions.map((id) => data.questionsById[id]).filter(Boolean);
    const clueSubject = `${person.name} (G${person.generation}${person.branch !== 'root' ? ` · ${person.branchLabel}` : ''})`;
    const clueContext = questions.length
      ? `${questions[0].title}: ${questions[0].prompt}`
      : '';

    drawerContent.innerHTML = `
      <div>
        <h2 class="drawer-name">${escapeHtml(person.name)}</h2>
        ${person.nickname ? `<p class="drawer-nickname">conhecida como “${escapeHtml(person.nickname)}”</p>` : ''}
        <p class="drawer-relation">${escapeHtml(relText)}${relAhn ? ` · Posição #${relAhn}` : ''}</p>
      </div>

      ${
        person.privacyMasked
          ? `<div class="drawer-privacy">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="flex-shrink:0;margin-top:1px"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
              <span><strong>Modo Privacidade ativo:</strong> datas exatas e detalhes sensíveis desta pessoa viva são ocultados na edição pública.</span>
            </div>`
          : ''
      }

      <div class="drawer-facts">
        <div>
          <div class="fact-label">Nascimento</div>
          <div class="fact-value">${escapeHtml(person.birthFormatted || 'A descobrir')}</div>
          ${person.birthPlace ? `<div class="fact-value" style="color:var(--ink-muted);font-size:12px;">${escapeHtml(person.birthPlace)}</div>` : ''}
        </div>
        <div>
          <div class="fact-label">${person.living ? 'Situação' : 'Falecimento'}</div>
          <div class="fact-value">${escapeHtml(person.living ? 'Viva / Vivo' : person.deathFormatted || 'A descobrir')}</div>
          ${!person.living && person.deathPlace ? `<div class="fact-value" style="color:var(--ink-muted);font-size:12px;">${escapeHtml(person.deathPlace)}</div>` : ''}
        </div>
        ${
          person.familySearchId
            ? `<div style="grid-column:1/-1;">
                <div class="fact-label">FamilySearch ID</div>
                <div class="fact-value mono" style="font-size:12.5px;">
                  <a href="https://www.familysearch.org/tree/person/details/${encodeURIComponent(person.familySearchId)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;text-underline-offset:3px;">
                    ${escapeHtml(person.familySearchId)} ↗
                  </a>
                </div>
              </div>`
            : ''
        }
      </div>

      ${person.notes ? `<div><h3 class="drawer-section-title">Notas</h3><p class="drawer-notes">${escapeHtml(person.notes.replace(/\*\*/g, '').replace(/\*/g, ''))}</p></div>` : ''}

      ${
        spouses.length
          ? `<div>
              <h3 class="drawer-section-title">Cônjuge</h3>
              <div class="drawer-link-list">
                ${spouses
                  .map(
                    (sp) => `<button type="button" class="drawer-person-btn" data-jump-person="${sp.id}">
                      <strong>${escapeHtml(sp.name)}</strong>
                      <span>${escapeHtml(sp.living ? 'casamento confirmado' : sp.displayYears || `G${sp.generation}`)}</span>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        parents.length
          ? `<div>
              <h3 class="drawer-section-title">Pais</h3>
              <div class="drawer-link-list">
                ${parents
                  .map(
                    (par) => `<button type="button" class="drawer-person-btn" data-jump-person="${par.id}">
                      <strong>${escapeHtml(par.name)}</strong>
                      <span>${escapeHtml(par.displayYears || `G${par.generation}`)}</span>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        siblings.length
          ? `<div>
              <h3 class="drawer-section-title">Irmãos confirmados</h3>
              <div class="drawer-link-list">
                ${siblings
                  .map(
                    (sib) => `<button type="button" class="drawer-person-btn" data-jump-person="${sib.id}">
                      <strong>${escapeHtml(sib.name)}</strong>
                      <span>${escapeHtml(sib.displayYears || 'colateral')}</span>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        sources.length
          ? `<div>
              <h3 class="drawer-section-title">Fontes (${sources.length})</h3>
              <div class="drawer-link-list">
                ${sources
                  .map(
                    (s) => `<a class="drawer-source-card" href="${data.base}/artefatos#${encodeURIComponent(s.id)}">
                      <strong>${escapeHtml(s.title)}</strong>
                      <span>${escapeHtml(s.category)} · ${escapeHtml(s.reference)}</span>
                    </a>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        questions.length
          ? `<div>
              <h3 class="drawer-section-title">Perguntas em aberto</h3>
              <div class="drawer-link-list">
                ${questions
                  .map(
                    (q) => `<div class="drawer-question-card">
                      <strong>${escapeHtml(q.title)}</strong>
                      <p>${escapeHtml(q.prompt)}</p>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div class="drawer-actions">
        <div class="drawer-root-row">
          ${
            !isActiveRoot
              ? `<button
                  type="button"
                  class="pill drawer-root-btn"
                  data-set-root="${escapeHtml(person.id)}"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                  </svg>
                  Ver como raiz
                </button>`
              : ''
          }
          <button
            type="button"
            class="pill drawer-copy-btn"
            data-copy-root-link="${escapeHtml(person.id)}"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span>Copiar link desta visão</span>
          </button>
        </div>
        <button
          type="button"
          class="pill pill-dark"
          style="width:100%;justify-content:center;padding:11px 18px;"
          data-open-clue
          data-clue-subject="${escapeHtml(clueSubject)}"
          data-clue-context="${escapeHtml(clueContext)}"
        >
          Enviar pista sobre esta pessoa
        </button>
      </div>
    `;

    drawerContent.querySelector<HTMLButtonElement>('[data-set-root]')?.addEventListener('click', (e) => {
      const targetId = (e.currentTarget as HTMLButtonElement).dataset.setRoot;
      if (targetId && peopleById[targetId]) {
        setRoot(targetId, { pushHistory: true, fit: true, closeDrawerAfter: true });
      }
    });

    drawerContent.querySelector<HTMLButtonElement>('[data-copy-root-link]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const targetId = btn.dataset.copyRootLink || defaultRootId;
      const link = buildRootUrl(targetId);
      const label = btn.querySelector('span');
      const ok = await copyTextToClipboard(link);
      if (label) {
        const original = label.textContent || 'Copiar link desta visão';
        label.textContent = ok ? 'Link copiado!' : 'Erro ao copiar';
        if (ok) btn.classList.add('is-copied');
        window.setTimeout(() => {
          label.textContent = original;
          btn.classList.remove('is-copied');
        }, 2000);
      }
    });

    drawerContent.querySelectorAll<HTMLButtonElement>('[data-jump-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = peopleById[btn.dataset.jumpPerson || ''];
        if (target) {
          selectedAhn = activePersonAhn[target.id] ?? null;
          selectedPersonId = target.id;
          renderChart();
          openPersonDrawer(target);
        }
      });
    });

    showDrawer();
  }

  function openUnknownDrawer(ahn: number, relation: string, branch: string) {
    if (!drawerMetaTop || !drawerContent) return;
    const branchInfo = data.branchMeta[branch];
    const gen = Math.floor(Math.log2(ahn)) + 1;
    const childAhn = Math.floor(ahn / 2);
    const child = activeAhnMap[childAhn];
    const matchingQuestions = Object.values(data.questionsById).filter(
      (q) => (child && q.relatedPeople.includes(child.id)) || q.branch === branch
    );

    drawerMetaTop.innerHTML = `
      <span class="badge-confidence desconhecido">Falta descobrir</span>
      <span class="badge-confidence">G${gen}</span>
      ${branchInfo ? `<span class="badge-confidence"><i class="branch-dot ${branch}"></i>${escapeHtml(branchInfo.label)}</span>` : ''}
    `;

    drawerContent.innerHTML = `
      <div>
        <h2 class="drawer-name">Ancestral a descobrir</h2>
        <p class="drawer-relation">${escapeHtml(relation)} · Posição #${ahn}</p>
      </div>

      <p class="drawer-notes">
        Esta posição ainda não possui documentação confirmada no arquivo.${
          child ? ` Ela corresponde a ${ahn % 2 === 0 ? 'um pai' : 'uma mãe'} de <strong>${escapeHtml(child.name)}</strong>.` : ''
        }
      </p>

      ${
        matchingQuestions.length
          ? `<div>
              <h3 class="drawer-section-title">Pistas e perguntas relacionadas</h3>
              <div class="drawer-link-list">
                ${matchingQuestions
                  .slice(0, 3)
                  .map(
                    (q) => `<div class="drawer-question-card">
                      <strong>${escapeHtml(q.title)}</strong>
                      <p>${escapeHtml(q.prompt)}</p>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button
          type="button"
          class="pill pill-dark"
          style="padding:10px 18px;"
          data-open-clue
          data-clue-subject="${escapeHtml(`${relation} (#${ahn}${branchInfo ? ` · ${branchInfo.label}` : ''})`)}"
          data-clue-context="${escapeHtml(child ? `Posição de ${ahn % 2 === 0 ? 'pai' : 'mãe'} de ${child.name}.` : 'Ancestral ainda sem documentação confirmada.')}"
        >
          Enviar pista sobre esta posição
        </button>
        <a class="pill pill-subtle" style="padding:10px 16px;" href="${data.base}/resumo">
          Ver perguntas em aberto →
        </a>
      </div>
    `;
    showDrawer();
  }

  drawerClose?.addEventListener('click', closeDrawer);
  backdrop?.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) closeDrawer();
  });

  // Expose helper for SearchPalette on the same page
  (window as any).__openPersonDrawer = (personId: string) => {
    const p = peopleById[personId];
    if (!p) return;
    const relAhn = activePersonAhn[p.id];
    const relGen = relAhn ? Math.floor(Math.log2(relAhn)) + 1 : 0;
    if (relGen > maxGenerations && relAhn) {
      maxGenerations = Math.min(8, Math.max(maxGenerations, relGen));
      syncGenUI();
    }
    selectedAhn = relAhn ?? null;
    selectedPersonId = p.id;
    renderChart();
    openPersonDrawer(p);
  };

  // Generation stepper controls
  const genDec = document.getElementById('gen-dec') as HTMLButtonElement | null;
  const genInc = document.getElementById('gen-inc') as HTMLButtonElement | null;
  const genAll = document.getElementById('gen-all') as HTMLButtonElement | null;
  const genLabel = document.getElementById('gen-label') as HTMLSpanElement | null;
  const mobileGenBadge = document.getElementById('mobile-gen-badge') as HTMLSpanElement | null;
  const cluesBtn = document.getElementById('toggle-clues') as HTMLButtonElement | null;

  function syncGenUI() {
    if (genLabel) genLabel.textContent = maxGenerations === 8 ? '8 gerações' : `${maxGenerations} gerações`;
    if (mobileGenBadge) mobileGenBadge.textContent = `${maxGenerations} ger.`;
    if (genDec) genDec.disabled = maxGenerations <= 2;
    if (genInc) genInc.disabled = maxGenerations >= 8;
    if (genAll) genAll.classList.toggle('is-active', maxGenerations === 8);
  }

  genDec?.addEventListener('click', () => {
    if (maxGenerations > 2) {
      maxGenerations--;
      syncGenUI();
      renderChart();
      fitToView(maxGenerations);
    }
  });

  genInc?.addEventListener('click', () => {
    if (maxGenerations < 8) {
      maxGenerations++;
      syncGenUI();
      renderChart();
      fitToView(maxGenerations);
    }
  });

  genAll?.addEventListener('click', () => {
    maxGenerations = 8;
    syncGenUI();
    renderChart();
    fitToView(maxGenerations);
  });

  cluesBtn?.addEventListener('click', () => {
    showClues = !showClues;
    cluesBtn.setAttribute('aria-pressed', String(showClues));
    cluesBtn.textContent = showClues ? 'Ocultar pistas' : 'Mostrar pistas';
    renderChart();
  });

  // Mobile collapsible controls
  const mobileToggle = document.getElementById('mobile-controls-toggle') as HTMLButtonElement | null;
  const mobileCollapsible = document.getElementById('hud-collapsible') as HTMLDivElement | null;
  const hudTopLeft = document.querySelector('.hud-top-left') as HTMLElement | null;

  mobileToggle?.addEventListener('click', () => {
    const open = mobileCollapsible?.classList.toggle('mobile-open') ?? false;
    hudTopLeft?.classList.toggle('mobile-expanded', open);
    mobileToggle.setAttribute('aria-expanded', String(open));
  });

  // Zoom controls
  document.getElementById('zoom-in')?.addEventListener('click', () => {
    animateLayerBriefly();
    d3Svg.call(zoomBehavior.scaleBy, 1.3);
  });
  document.getElementById('zoom-out')?.addEventListener('click', () => {
    animateLayerBriefly();
    d3Svg.call(zoomBehavior.scaleBy, 0.77);
  });
  document.getElementById('zoom-fit')?.addEventListener('click', () => {
    fitToView(maxGenerations, true);
  });
  document.getElementById('zoom-fullscreen')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Fade out bottom hint after first interaction
  const hint = document.getElementById('chart-hint');
  wrapEl.addEventListener(
    'pointerdown',
    () => {
      if (hint) hint.style.opacity = '0';
    },
    { once: true }
  );

  // Initial render & fit
  syncRootUI();
  syncGenUI();
  renderChart();
  fitToView(maxGenerations, false);

  window.addEventListener('resize', () => {
    fitToView(maxGenerations, false);
  });

  window.addEventListener('popstate', () => {
    const nextRoot = getValidRootFromUrl();
    setRoot(nextRoot, { pushHistory: false, fit: true, closeDrawerAfter: true });
    const params = new URLSearchParams(window.location.search);
    const personParam = params.get('person');
    if (personParam && peopleById[personParam]) {
      (window as any).__openPersonDrawer(personParam);
    }
  });

  // Support deep link ?person=<id>
  const params = new URLSearchParams(window.location.search);
  const initialPerson = params.get('person');
  if (initialPerson && peopleById[initialPerson]) {
    (window as any).__openPersonDrawer(initialPerson);
  }
}
