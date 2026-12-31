import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { escapeHtml, linked } from '../../shared/mail.ts';
import { msg } from '../lang/index.ts';

/** Values of src/web/styles/tokens.css, [light, dark]: mail programs read no custom properties. */
const C = { ground: ['#f2f4f1', '#111411'], sheet: ['#fdfefc', '#1a1f1a'], field: ['#dbe64c', '#333a12'], onField: ['#171b16', '#f2f7c4'], ink: ['#171b16', '#ecf0e9'], meta: ['#5a6257', '#a1aa9c'], accent: ['#1d46c9', '#a9bcff'], onAccent: ['#fdfefc', '#0f1c52'], warn: ['#8a4600', '#f4b36a'], brace: ['#171b16', '#dbe64c'] } as const;
const TEXT = "font-family:'Encode Sans','Segoe UI',-apple-system,Roboto,Arial,sans-serif;";
const HEAD = `${TEXT}font-weight:700;`;
const DARK = `.ground{background:${C.ground[1]}!important}.sheet{background:${C.sheet[1]}!important}.field{background:${C.field[1]}!important;color:${C.onField[1]}!important}.ink{color:${C.ink[1]}!important}.meta{color:${C.meta[1]}!important}.warn{color:${C.warn[1]}!important}.brace{border-color:${C.brace[1]}!important}.link a{color:${C.accent[1]}!important}.button{background:${C.accent[1]}!important}.button a{color:${C.onAccent[1]}!important}`;

/** The one drawing a mail may carry: a total and its parts. `closed` only when the parts add up to the whole and none is open. */
export interface MailBrace { whole: string; label: string; closed: boolean; parts: { name: string; note: string; open?: boolean }[] }
/** The brace in plain text; put it into the mail as a paragraph of its own, the HTML part draws it there. */
export const braceText = (b: MailBrace) => `${b.whole} ${b.label}:\n${b.parts.map((p) => `- ${p.name}: ${p.note}`).join('\n')}`;

/** Made of table borders, so it works without images; without rounded corners it reads as a square bracket. */
function drawBrace(b: MailBrace) {
  const half = Math.ceil(b.parts.length / 2);
  const line = `3px solid ${C.brace[0]}`;
  const spine = (style: string, span = 1) => `<td${span > 1 ? ` rowspan="${span}"` : ''} class="brace" width="10" style="padding:0;font-size:0;line-height:0;${style}">&nbsp;</td>`;
  const whole = (html: string, span: number, valign: string) => `<td${span > 1 ? ` rowspan="${span}"` : ''} class="ink" valign="${valign}" style="padding:0;${TEXT}color:${C.ink[0]}">${html}</td>`;
  // One part still needs two halves: the second row then holds only the lower arm.
  const rows = [...b.parts, ...(b.parts.length === 1 ? [null] : [])].map((p, i, all) => {
    const last = i === all.length - 1;
    const arm = `border-left:3px ${last && !b.closed ? 'dashed' : 'solid'} ${C.brace[0]};${i === 0 ? `border-top:${line};border-top-left-radius:10px;` : ''}${last && b.closed ? `border-bottom:${line};border-bottom-left-radius:10px;` : ''}`;
    const head = i === 0 ? whole(`<span style="font-size:26px;line-height:30px;font-weight:700;white-space:nowrap">${escapeHtml(b.whole).replace(/ /g, '&nbsp;')}</span>&nbsp;`, half, 'bottom') + spine(`border-bottom:${line}`, half)
      : i === half ? whole(`<span class="meta" style="font-size:15px;line-height:20px;color:${C.meta[0]}">${escapeHtml(b.label)}</span>`, all.length - half, 'top') + spine('', all.length - half) : '';
    const part = p ? `<b>${escapeHtml(p.name)}</b><br><span${p.open ? ` class="warn" style="color:${C.warn[0]}"` : ''}>${escapeHtml(p.note)}</span>` : '&nbsp;';
    return `<tr>${head}${spine(arm)}<td class="ink" width="100%" style="padding:9px 0 9px 8px;${TEXT}font-size:16px;line-height:22px;color:${C.ink[0]};overflow-wrap:anywhere">${part}</td></tr>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:separate">${rows.join('')}</table>`;
}

/** A line that is only a link, "https://…" or "Label: https://…"; with a full stop after it, it stays text. */
const LINK_LINE = /^((?:[^\n]+: )?https?:\/\/\S*[^\s.,;:!?)>])$/gm;

/** The name is wider than a phone in the size of the heading: it breaks between its words, not anywhere. */
const LONG_NAME = 'OpenVerwendungs&shy;nachweis';

/**
 * The one frame of every mail: logo and name on the rail colour, subject as title, the text on a white sheet. Made from
 * the plain text, so both parts always say the same. A line that is only a link into the app (`base`, its address with
 * /app) becomes a button with the address below it; a `letter`, written by a person, stays as written. Only the logo loads.
 */
export function mailHtml(m: { lang: UiLang; subject: string; text: string; base: string; letter?: boolean; brace?: MailBrace }) {
  const drawn = m.brace && braceText(m.brace);
  const prose = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => p === drawn ? drawBrace(m.brace!) : `<p class="ink link" style="margin:0 0 16px;${TEXT}font-size:17px;line-height:26px;color:${C.ink[0]};overflow-wrap:anywhere">${linked(p).replace(/<a /g, `<a style="color:${C.accent[0]}" `)}</p>`).join('\n');
  // The capture group puts the link lines at the odd places.
  const parts = m.letter ? [m.text] : m.text.split(LINK_LINE);
  const html = parts.map((part, i) => {
    const [, label, target = ''] = i % 2 ? /^(?:(.+?): )?(https?:\/\/\S+)$/.exec(part)! : [];
    if (!URL.canParse(target) || new URL(target).origin !== new URL(m.base).origin) return prose(part);
    const url = escapeHtml(target);
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0"><tr><td class="button" style="border-radius:6px;background:${C.accent[0]};mso-padding-alt:12px 24px"><a href="${url}" style="display:inline-block;padding:12px 24px;mso-padding-alt:0;${TEXT}font-size:17px;line-height:24px;font-weight:700;color:${C.onAccent[0]};text-decoration:none">${escapeHtml(label ?? msg(m.lang, 'mail.open'))}</a></td></tr></table>
<p class="meta" style="margin:0 0 24px;${TEXT}font-size:15px;line-height:22px;color:${C.meta[0]};overflow-wrap:anywhere">${url}</p>`;
  });
  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(m.subject)}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${DARK}}</style></head>
<body class="ground" style="margin:0;padding:0;background:${C.ground[0]}">
<table role="presentation" class="ground" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground[0]}"><tr><td align="center" style="padding:16px 8px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td class="field" style="padding:12px 24px;background:${C.field[0]};${HEAD}font-size:18px;line-height:36px;color:${C.onField[0]}"><img src="${escapeHtml(m.base)}/logo-mail.png" width="36" height="36" alt="" style="border:0;vertical-align:middle;margin-right:12px">${escapeHtml(BRAND.name)}</td></tr>
<tr><td class="sheet" style="padding:32px 24px 16px;background:${C.sheet[0]}">
<h1 class="ink" style="margin:0 0 24px;${HEAD}font-size:26px;line-height:32px;color:${C.ink[0]};overflow-wrap:anywhere;text-wrap:balance">${escapeHtml(m.subject).replaceAll(BRAND.name, LONG_NAME)}</h1>
${html.join('\n')}
</td></tr></table></td></tr></table>
</body></html>`;
}
