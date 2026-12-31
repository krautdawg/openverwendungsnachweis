import { formatDate } from '../dates.ts';
import type { ConditionKey, ConditionValue } from './conditions.ts';

/**
 * Values of official general conditions (ANBest-P), to be compared with one's own notice. Every cell was read in the
 * file at `url` on `readOn`; the texts themselves are not in this repository. A template fills values, it proves
 * nothing: each value counts only after a person confirmed it against the letter. A new version of a text is a new
 * entry; entries are never changed, fundings keep the values they have (design D13).
 */
type TemplateValues = { [K in Exclude<ConditionKey, 'period' | 'spend' | 'layout'>]?: { value: ConditionValue<K>; place: string } };
export const TEMPLATE_NOTES = ['draw_usual', 'more_by_authority', 'interim_exceptions', 'inventory_older', 'discounts_deducted', 'mostly_public', 'vat_belongs', 'interim_not_stated', 'spend_not_stated', 'no_lump_sums'] as const;
export type TemplateNote = (typeof TEMPLATE_NOTES)[number];

export interface Template {
  key: string;
  name: { de: string; en: string };
  /** Which version of the text this is. */
  edition: { de: string; en: string };
  url: string;
  readOn: string;
  /** The file is a copy at an authority, not the place where the rule is promulgated. */
  copy: boolean;
  values: TemplateValues;
  /** The limit for payouts on request, offered only once a person says the money is paid out that way. Never filled in. */
  spend: { value: ConditionValue<'spend'>; place: string } | null;
  notes: readonly TemplateNote[];
}

const BUND = 'https://www.bva.bund.de/SharedDocs/Downloads/DE/Aufgaben/ZMB/Zuwendungen_national/Nebenbestimmungen/nebenbestimmungen_anbest_p_';
const READ = '2026-12-29';

/** `from`: the day the edition applies from, as printed at the top of the file. */
const federal = (year: number, from: string): Template => ({
  key: `bund-${year}`,
  name: { de: 'Bund, ANBest-P', en: 'Federal government, ANBest-P' },
  edition: { de: `Fassung ab ${formatDate(from)}`, en: `edition from ${formatDate(from)}` },
  url: `${BUND}${year}.pdf?__blob=publicationFile`,
  readOn: READ,
  copy: false,
  values: {
    overrun: { value: { rule: 'percent', percent: 20 }, place: 'Nr. 1.2' },
    proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
    interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
    inventory: { value: { overCents: 80_000, basis: 'net' }, place: 'Nr. 4.2' },
    retention: { value: { years: 5 }, place: 'Nr. 6.5' },
  },
  spend: { value: { procedure: 'request', weeks: 6 }, place: 'Nr. 8.5' },
  notes: ['draw_usual', 'more_by_authority', 'no_lump_sums'],
});

export const TEMPLATES: readonly Template[] = [
  federal(2026, '2026-09-08'),
  federal(2025, '2025-04-24'),
  federal(2024, '2024-06-28'),
  federal(2019, '2019-06-13'),
  {
    key: 'bb-2025',
    name: { de: 'Brandenburg, ANBest-P', en: 'Brandenburg, ANBest-P' },
    edition: { de: 'Anlage 15 in der Fassung vom 17.12.2025', en: 'Annex 15 as amended on 17 December 2025' },
    url: 'https://bravors.brandenburg.de/sixcms/media.php/66/Anlage%2015%20zu%20VV%20Nr.%205.1%20zu%20%C2%A7%2044%20LHO.242860.pdf',
    readOn: READ,
    copy: false,
    values: {
      overrun: { value: { rule: 'percent', percent: 30 }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 80_000, basis: 'net' }, place: 'Nr. 4.2' },
      retention: { value: { years: 10 }, place: 'Nr. 6.6' },
    },
    spend: { value: { procedure: 'request', months: 3 }, place: 'Nr. 1.4 und 5.4' },
    notes: ['more_by_authority', 'interim_exceptions', 'inventory_older', 'no_lump_sums'],
  },
  {
    key: 'nw-2026',
    name: { de: 'Nordrhein-Westfalen, ANBest-P', en: 'North Rhine-Westphalia, ANBest-P' },
    edition: { de: 'gültig ab 24.11.2026', en: 'in force from 24 November 2026' },
    url: 'https://recht.nrw.de/system/files/2026-11/mb2026-335-anlage3.pdf',
    readOn: READ,
    copy: false,
    values: {
      overrun: { value: { rule: 'total' }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'request', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 100_000, basis: 'net' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.10' },
    },
    spend: { value: { procedure: 'request', months: 4 }, place: 'Nr. 8.5' },
    notes: ['no_lump_sums'],
  },
  {
    key: 'nw-2026-04',
    name: { de: 'Nordrhein-Westfalen, ANBest-P', en: 'North Rhine-Westphalia, ANBest-P' },
    edition: { de: 'gültig vom 22.04.2026 bis 23.11.2026', en: 'in force from 22 April 2026 to 23 November 2026' },
    url: 'https://recht.nrw.de/system/files/2026-04/anlage-2-zu-nr-5.1-zu-ss-44-anbest-p.pdf',
    readOn: '2026-12-30',
    copy: false,
    values: {
      overrun: { value: { rule: 'total' }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 80_000, basis: 'net' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.8' },
    },
    spend: { value: { procedure: 'request', months: 2 }, place: 'Nr. 8.5' },
    notes: ['no_lump_sums'],
  },
  {
    key: 'nw-2025',
    name: { de: 'Nordrhein-Westfalen, ANBest-P', en: 'North Rhine-Westphalia, ANBest-P' },
    edition: { de: 'gültig vom 07.06.2025 bis 21.04.2026', en: 'in force from 7 June 2025 to 21 April 2026' },
    url: 'https://recht.nrw.de/system/files/VA/22295-42360-mbl25-1anlage03.pdf',
    readOn: '2026-12-30',
    copy: false,
    values: {
      overrun: { value: { rule: 'total' }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 80_000, basis: 'net' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.8' },
    },
    spend: { value: { procedure: 'request', months: 2 }, place: 'Nr. 8.5' },
    notes: ['no_lump_sums'],
  },
  {
    key: 'by-2026',
    name: { de: 'Bayern, ANBest-P', en: 'Bavaria, ANBest-P' },
    edition: { de: 'Stand 01.06.2026', en: 'as of 1 June 2026' },
    url: 'https://www.gesetze-bayern.de/Content/Resource?path=resources%2fVVBayHO_BayVV630-F-073-000-KF-016-VV44-Anlage2.pdf',
    readOn: READ,
    copy: false,
    values: {
      overrun: { value: { rule: 'consent' }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'same_day' }, place: 'Nr. 7.1' },
      inventory: { value: { overCents: 80_000, basis: 'net' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.2' },
    },
    spend: null,
    notes: ['interim_not_stated', 'spend_not_stated', 'discounts_deducted', 'mostly_public', 'no_lump_sums'],
  },
  {
    key: 'he-2026',
    name: { de: 'Hessen, ANBest-P', en: 'Hesse, ANBest-P' },
    edition: { de: 'geändert am 10.09.2026, Kopie der WIBank, Stand 09/2026', en: 'amended on 10 September 2026, copy at WIBank, as of September 2026' },
    url: 'https://www.wibank.de/resource/blob/wibank/604978/98d7004485c14f12be45629b9d563c1b/anbest-projektfoerderung-data.pdf',
    readOn: '2026-12-30',
    copy: true,
    values: {
      overrun: { value: { rule: 'percent', percent: 50 }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 80_000, basis: 'cost' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.8' },
    },
    spend: { value: { procedure: 'request', months: 3 }, place: 'Nr. 8.5' },
    notes: ['more_by_authority', 'vat_belongs', 'no_lump_sums'],
  },
  {
    key: 'he-2025',
    name: { de: 'Hessen, ANBest-P', en: 'Hesse, ANBest-P' },
    edition: { de: 'Behördenkopie eines Ministeriums, Stand 10/2025', en: 'copy at a ministry, as of October 2025' },
    url: 'https://soziales.hessen.de/sites/soziales.hessen.de/files/2026-08/anl7_vv_zu_44lho_anlage_2_anbest-p.pdf',
    readOn: READ,
    copy: true,
    values: {
      overrun: { value: { rule: 'percent', percent: 50 }, place: 'Nr. 1.2' },
      proof_due: { value: { months: 6, count: 'month_end' }, place: 'Nr. 6.1' },
      interim: { value: { rule: 'yearly', months: 4 }, place: 'Nr. 6.1' },
      inventory: { value: { overCents: 80_000, basis: 'cost' }, place: 'Nr. 4.2' },
      retention: { value: { years: 5 }, place: 'Nr. 6.8' },
    },
    spend: { value: { procedure: 'request', months: 3 }, place: 'Nr. 8.5' },
    notes: ['more_by_authority', 'vat_belongs', 'no_lump_sums'],
  },
];

export const templateOf = (key: string) => TEMPLATES.find((t) => t.key === key);
