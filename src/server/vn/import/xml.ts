import { badLine } from './text.ts';

/**
 * The XML a bank statement or a spreadsheet needs and nothing else: elements, text, CDATA, comments. A DTD is refused, so there are no
 * entities beyond the five of XML itself, nothing expands and nothing is loaded (from openbetreuung).
 */
export interface XmlNode { name: string; line: number; attrs: Record<string, string>; children: XmlNode[]; text: string }

const NAMED = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]]);
const broken = (line: number) => badLine(line, 'Die XML-Datei ist beschädigt.');

function plain(s: string, line: number) {
  return s.replace(/&([^;&\s]{0,12};?)/g, (_, body: string) => {
    const name = body.endsWith(';') ? body.slice(0, -1) : '';
    const code = /^#(\d+|x[0-9a-f]+)$/i.exec(name)?.[1];
    const n = code === undefined ? NaN : /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
    // Half a surrogate pair is no character, and the database refuses it.
    const out = NAMED.get(name) ?? (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : undefined);
    if (out === undefined) throw broken(line);
    return out;
  });
}

export function readXml(text: string): XmlNode {
  const root: XmlNode = { name: '', line: 1, attrs: {}, children: [], text: '' };
  const open = [root];
  let [at, line] = [0, 1];
  const move = (to: number) => {
    for (let i = at; i < to; i++) if (text[i] === '\n') line++;
    at = to;
  };
  const until = (mark: string, from: number) => {
    const end = text.indexOf(mark, from);
    if (end < 0) throw broken(line);
    return end;
  };
  while (at < text.length) {
    const here = open.at(-1)!;
    if (text[at] !== '<') {
      const next = text.indexOf('<', at);
      const end = next < 0 ? text.length : next;
      here.text += plain(text.slice(at, end), line);
      move(end);
    } else if (text.startsWith('<!--', at)) move(until('-->', at + 4) + 3);
    else if (text.startsWith('<![CDATA[', at)) {
      const end = until(']]>', at);
      here.text += text.slice(at + 9, end);
      move(end + 3);
    } else if (text.startsWith('<!', at)) throw badLine(line, 'Die XML-Datei enthält eine Dokumentdefinition (DTD). Solche Dateien nimmt die App nicht an.');
    else if (text.startsWith('<?', at)) move(until('?>', at) + 2);
    else {
      const end = until('>', at);
      const tag = text.slice(at + 1, end);
      const m = /^(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)$/.exec(tag);
      if (!m) throw broken(line);
      const [, closing, name, attrs, empty] = m as unknown as [string, string, string, string, string];
      if (closing) {
        if (here === root || here.name !== name) throw broken(line);
        open.pop();
      } else {
        const node: XmlNode = { name, line, attrs: {}, children: [], text: '' };
        for (const a of attrs.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]!] = plain(a[2] ?? a[3] ?? '', line);
        here.children.push(node);
        if (!empty) open.push(node);
      }
      move(end + 1);
    }
  }
  if (open.length > 1 || root.children.length !== 1) throw broken(line);
  return root.children[0]!;
}

/** All elements at a path below a node. */
export const all = (n: XmlNode, path: string): XmlNode[] => path.split('/').reduce<XmlNode[]>((list, name) => list.flatMap((x) => x.children.filter((c) => c.name === name)), [n]);
/** Text of the first of these paths that has one, or ''. */
export const textAt = (n: XmlNode, ...paths: string[]) => paths.map((p) => all(n, p)[0]?.text.trim()).find(Boolean) ?? '';
