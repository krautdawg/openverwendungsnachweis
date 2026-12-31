/**
 * Interface texts of the language framework: the switch and the legal footer. Catalog files: core (this), shell
 * (platform pages), agents (Agenten page); a product adds its own file (e.g. product.ts) and merges it in lang/index.ts.
 * Keys are prefixed with their area so files never collide; {name} placeholders stay in every language.
 */
const de = {
  'lang.switch.label': 'Sprache: {name}. Wechseln zu {other}',
  'auth.signIn.title': 'Anmelden',
  'shell.signOut': 'Abmelden',
  'legal.operatedBy': '{brand} wird betrieben von {operator}.',
  'legal.nav': 'Rechtliches',
  'legal.imprint': 'Impressum',
  'legal.privacy': 'Datenschutz',
  'legal.source': 'Quellcode (AGPL-3.0)',
  'legal.sourceArchive': 'Quellcode dieser Version',
} as const;

const en: Record<keyof typeof de, string> = {
  'lang.switch.label': 'Language: {name}. Switch to {other}',
  'auth.signIn.title': 'Sign in',
  'shell.signOut': 'Sign out',
  'legal.operatedBy': '{brand} is operated by {operator}.',
  'legal.nav': 'Legal',
  'legal.imprint': 'Legal notice',
  'legal.privacy': 'Privacy',
  'legal.source': 'Source code (AGPL-3.0)',
  'legal.sourceArchive': 'Source code of this version',
};

export const core = { de, en };
