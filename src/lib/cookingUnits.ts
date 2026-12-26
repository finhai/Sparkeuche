export type UnitSystem = 'metric' | 'imperial';

export const UNIT_SYSTEM_LABELS: Record<UnitSystem, string> = {
  metric: 'Metrisch (g, ml, °C)',
  imperial: 'Imperial (oz, cup, °F)',
};

function parseNum(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/').map((s) => Number.parseFloat(s.trim()));
    if (Number.isFinite(a) && Number.isFinite(b) && b !== 0) return a / b;
  }
  return Number.parseFloat(cleaned);
}

function fmtImperialNumber(val: number, decimals = 1): string {
  if (!Number.isFinite(val)) return String(val);
  if (val >= 10) return String(Math.round(val));
  const rounded = Math.round(val * 10 ** decimals) / 10 ** decimals;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals).replace(/\.0$/, '');
}

function formatCups(ml: number): string {
  const cups = ml / 240;
  // Snap common culinary cup fractions for cleaner kitchen reading
  const fracMap: Array<[number, string]> = [
    [0.25, '¼ cup'],
    [0.33, '⅓ cup'],
    [0.5, '½ cup'],
    [0.67, '⅔ cup'],
    [0.75, '¾ cup'],
    [1, '1 cup'],
    [1.25, '1¼ cups'],
    [1.5, '1½ cups'],
    [1.75, '1¾ cups'],
    [2, '2 cups'],
    [2.5, '2½ cups'],
    [3, '3 cups'],
    [4, '4 cups'],
  ];
  for (const [target, label] of fracMap) {
    if (Math.abs(cups - target) <= 0.04) {
      return label;
    }
  }
  const rounded = fmtImperialNumber(cups, 1);
  return `${rounded} ${Number.parseFloat(rounded) === 1 ? 'cup' : 'cups'}`;
}

function convertSingleMeasure(val: number, rawUnit: string): string {
  const u = rawUnit.toLowerCase().replace(/\.$/, '');
  if (!Number.isFinite(val) || val <= 0) return `${val} ${rawUnit}`;

  switch (u) {
    case 'g':
    case 'gr':
    case 'gramm': {
      if (val >= 454) {
        const lb = val / 453.59237;
        return `${fmtImperialNumber(lb, lb >= 2 ? 1 : 2).replace(/\.00$/, '')} lb`;
      }
      const oz = val / 28.349523125;
      return `${fmtImperialNumber(oz, oz < 1 ? 2 : 1)} oz`;
    }
    case 'kg': {
      const lb = val * 2.20462262;
      return `${fmtImperialNumber(lb, 1)} lb`;
    }
    case 'ml': {
      if (val <= 10) {
        const tsp = val / 4.92892;
        return `${fmtImperialNumber(tsp, tsp < 2 ? 1 : 0)} tsp`;
      }
      if (val <= 45) {
        const tbsp = val / 14.7868;
        return `${fmtImperialNumber(tbsp, tbsp < 2 ? 1 : 0)} tbsp`;
      }
      if (val >= 55 && val <= 980) {
        return formatCups(val);
      }
      const flOz = val / 29.5735296;
      return `${fmtImperialNumber(flOz, 1)} fl oz`;
    }
    case 'cl': {
      return convertSingleMeasure(val * 10, 'ml');
    }
    case 'l':
    case 'liter': {
      const ml = val * 1000;
      if (val <= 1.2) {
        return formatCups(ml);
      }
      const qt = val * 1.0566882;
      return `${fmtImperialNumber(qt, 1)} qt`;
    }
    case 'el':
      return `${fmtImperialNumber(val, 1)} tbsp`;
    case 'tl':
      return `${fmtImperialNumber(val, 1)} tsp`;
    case 'cm': {
      const inches = val / 2.54;
      return `${fmtImperialNumber(inches, 1)} in`;
    }
    case '°c':
    case 'c': {
      const f = Math.round((val * 9) / 5 + 32);
      return `${f} °F`;
    }
    default:
      return `${String(val).replace('.', ',')} ${rawUnit}`;
  }
}

const SINGLE_TEMP_RE = /(\d+(?:[.,]\d+)?)\s*(?:–|-|bis)\s*(\d+(?:[.,]\d+)?)\s*°\s*C\b|(\d+(?:[.,]\d+)?)\s*°\s*C\b/gi;
const MEASURE_RANGE_RE =
  /(^|[\s(≈~ca.,;:])(\d+(?:[.,]\d+)?)\s*(?:–|-|bis)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramm|ml|cl|l|liter|cm|EL|TL)\b/gi;
const MEASURE_SINGLE_RE =
  /(^|[\s(≈~ca.,;:])(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s*(kg|g|gr|gramm|ml|cl|l|liter|cm|EL|TL)\b/gi;

/**
 * Converts a recipe ingredient amount string to the chosen cooking unit system.
 * Non-convertible German household units (Stk., Bund, Knolle, Zehe, Prise, Pack.) remain untouched.
 */
export function formatIngredientForUnitSystem(amount: string, system: UnitSystem): string {
  const raw = (amount || '').trim();
  if (!raw || system === 'metric') return raw;

  return convertInlineMeasures(raw);
}

/**
 * Converts embedded temperatures (°C -> °F), weights (g/kg -> oz/lb),
 * liquids (ml/l -> tsp/tbsp/cups/qt), spoons (EL/TL -> tbsp/tsp), and lengths (cm -> in)
 * inside free-form cooking step instructions.
 */
export function convertRecipeStepUnits(stepText: string, system: UnitSystem): string {
  const raw = (stepText || '').trim();
  if (!raw || system === 'metric') return raw;

  return convertInlineMeasures(raw);
}

function convertInlineMeasures(text: string): string {
  let out = text.replace(SINGLE_TEMP_RE, (_m, r1, r2, single) => {
    if (single !== undefined) {
      const c = parseNum(single);
      return Number.isFinite(c) ? `${Math.round((c * 9) / 5 + 32)} °F` : _m;
    }
    const c1 = parseNum(r1);
    const c2 = parseNum(r2);
    if (!Number.isFinite(c1) || !Number.isFinite(c2)) return _m;
    return `${Math.round((c1 * 9) / 5 + 32)}–${Math.round((c2 * 9) / 5 + 32)} °F`;
  });

  // Replace ranges first so single-measure regex does not corrupt the upper bound only
  out = out.replace(MEASURE_RANGE_RE, (full, prefix, n1, n2, unit) => {
    const v1 = parseNum(n1);
    const v2 = parseNum(n2);
    if (!Number.isFinite(v1) || !Number.isFinite(v2)) return full;
    const c1 = convertSingleMeasure(v1, unit);
    const c2 = convertSingleMeasure(v2, unit);
    return `${prefix}${c1}–${c2}`;
  });

  out = out.replace(MEASURE_SINGLE_RE, (full, prefix, n, unit) => {
    const v = parseNum(n);
    if (!Number.isFinite(v)) return full;
    return `${prefix}${convertSingleMeasure(v, unit)}`;
  });

  return out;
}
