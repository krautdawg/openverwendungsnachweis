import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePlan, readCents } from '../../../src/shared/vn/parsePlan.ts';

const short = (text: string) => {
  const r = parsePlan(text, 'de');
  return { lines: r.lines.map((l) => `${l.kind[0]} ${l.label}: ${l.cents}`), errors: r.errors.map((e) => `${e.line} ${e.message.split('.')[0]}`) };
};

describe('amounts', () => {
  it('are read in German and English spelling, and nothing else is an amount', () => {
    for (const [text, cents] of [
      ['6.000,00', 600_000], ['6000', 600_000], ['6.000', 600_000], ['6,000.00', 600_000], ['1.234.567,8', 123_456_780], ['12,5', 1_250], ['12.50 €', 1_250], ['6\u00a0000,00\u00a0€', 600_000], ['EUR 7', 700], ['0', 0], ['0,00', 0], ['\u22125,00', -500],
      ['', null], ['Personal', null], ['1,2345', null], ['1.23.4', null], ['000,00', null], ['12 34', null], ['1e5', null], ['20 %', null], ['99999999999999', null],
    ] as const) expect(readCents(text), text).toBe(cents);
  });
});

describe('a pasted plan', () => {
  it('takes name and amount from a spreadsheet, with and without a header', () => {
    expect(short('1 Personal\t6.000,00\n2 Honorare\t2.000,00\r\n\r\n3 Sachkosten\t1.000,00 €')).toEqual({ lines: ['e 1 Personal: 600000', 'e 2 Honorare: 200000', 'e 3 Sachkosten: 100000'], errors: [] });
    expect(short('Nr.\tBezeichnung\tIst\tBewilligt (€)\n1\tPersonal\t5.900,00\t6.000,00')).toEqual({ lines: ['e 1 Personal: 600000'], errors: [] });
    expect(short('1.1\tPersonal\t6000')).toEqual({ lines: ['e 1.1 Personal: 600000'], errors: [] });
    expect(short('Personal 6.000,00\nMiete Saal 3 1.200,50 €')).toEqual({ lines: ['e Personal: 600000', 'e Miete Saal 3: 120050'], errors: [] });
  });

  it('knows income by its column or its heading', () => {
    expect(short('Ausgaben\nPersonal\t100\nEinnahmen:\nZuwendung\t80\nEigenmittel\t20')).toEqual({ lines: ['e Personal: 10000', 'i Zuwendung: 8000', 'i Eigenmittel: 2000'], errors: [] });
    expect(short('Position;Art;Betrag\nPersonal;Ausgabe;100\nSpenden;Einnahme;100\nRest;Vielleicht;1')).toEqual({ lines: ['e Personal: 10000', 'i Spenden: 10000'], errors: ['4 Es ist nicht klar, ob das eine Ausgabe oder eine Einnahme ist'] });
    const sample = readFileSync('src/server/vn/import/samples/finanzplan.csv', 'utf8').split('\n').filter((l) => !l.startsWith('Stadt')).join('\n');
    expect(short(sample)).toEqual({ lines: ['e 1 Personal: 600000', 'e 2 Honorare: 200000', 'e 3 Sachkosten: 100000', 'i Zuwendung: 720000', 'i Eigenmittel: 180000'], errors: [] });
  });

  it('names every row it did not take, and never takes a total or a guess', () => {
    expect(short('Personal\t6.000,00\t5.900,00\nHonorare\nSumme\t100\nAusgaben\t9.000,00\nMiete\t-5\n\t70\nMiete\t10\nmiete \t20\nPorto\t1,2345\nRaum 6 500,00')).toEqual({
      lines: ['e Miete: 1000'],
      errors: ['1 Hier stehen mehrere Beträge', '2 Hier steht kein Betrag', '3 Das ist eine Summe', '4 Das ist eine Summe', '5 Der Betrag ist kleiner als 0', '6 Hier fehlt der Name der Position', '8 Diese Position steht schon weiter oben', '9 Der Betrag hat mehr als zwei Stellen nach dem Komma, oder er ist zu hoch', '10 Hier steht kein Betrag'],
    });
    expect(short('Raum 6 500,00')).toEqual({ lines: [], errors: ['1 Vor dem Betrag steht noch eine Zahl'] });
    expect(parsePlan('Honorare', 'en').errors).toEqual([{ line: 1, text: 'Honorare', message: 'There is no amount here.' }]);
    expect(short('')).toEqual({ lines: [], errors: [] });
    expect(short(Array.from({ length: 201 }, (_, i) => `P${i}\t1`).join('\n'))).toMatchObject({ lines: { length: 200 }, errors: ['201 Mehr als 200 Positionen gehen nicht'] });
  });
});
