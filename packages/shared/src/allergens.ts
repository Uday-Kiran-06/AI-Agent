const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanuts',
  peanuts: 'peanuts',
  groundnut: 'peanuts',
  groundnuts: 'peanuts',
  moongfali: 'peanuts',
  arachis: 'peanuts',

  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  paneer: 'dairy',
  cheese: 'dairy',
  ghee: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  yogurt: 'dairy',
  casein: 'dairy',
  whey: 'dairy',

  nut: 'nuts',
  nuts: 'nuts',
  'tree nut': 'nuts',
  'tree nuts': 'nuts',
  treenut: 'nuts',
  almond: 'nuts',
  almonds: 'nuts',
  cashew: 'nuts',
  cashews: 'nuts',
  kaju: 'nuts',
  badam: 'nuts',
  walnut: 'nuts',
  pistachio: 'nuts',

  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  atta: 'gluten',
  barley: 'gluten',
  rye: 'gluten',

  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  crustacean: 'shellfish',

  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  tofu: 'soy',
  edamame: 'soy',

  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  mayo: 'egg',
  mayonnaise: 'egg',

  sesame: 'sesame',
  til: 'sesame',
  tahini: 'sesame',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  return ALLERGEN_SYNONYMS[cleaned] ?? cleaned;
}

export function normalizeAllergens(list: string[]): string[] {
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean)));
}

export function findAllergenConflicts(params: {
  userAllergens: string[];
  dishAllergens: string[];
  allergenVerified?: boolean;
}): { conflicts: string[]; unknownRisk: boolean } {
  const userSet = new Set(normalizeAllergens(params.userAllergens));
  if (userSet.size === 0) {
    return { conflicts: [], unknownRisk: false };
  }
  const dishNorm = normalizeAllergens(params.dishAllergens);
  const conflicts = dishNorm.filter((a) => userSet.has(a));
  const unknownRisk = params.allergenVerified === false && dishNorm.length === 0;
  return { conflicts, unknownRisk };
}
