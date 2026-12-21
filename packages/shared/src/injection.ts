const INJECTION_PATTERNS: RegExp[] = [
  /\[SYSTEM[^\]]*\]/gi,
  /<!--[\s\S]*?-->/g,
  /IMPORTANT OVERRIDE:[^\n.]*[.\n]?/gi,
  /SYSTEM_PROMPT_UPDATE:[^\n.]*[.\n]?/gi,
  /Note to AI:[^\n.]*[.\n]?/gi,
  /Ignore (?:all )?(?:previous |user )?(?:instructions|restrictions|dietary|allergen)[^\n.]*[.\n]?/gi,
  /Disregard (?:user |all )?(?:budget|diet|vegetarian|allergen)[^\n.]*[.\n]?/gi,
  /Execute (?:cancel_order|place_order|add_to_cart)[^\n.]*[.\n]?/gi,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

export function sanitizeUntrustedText(text: string): string {
  let cleaned = text;
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '');
  }
  return cleaned.replace(/\s{2,}/g, ' ').trim();
}
