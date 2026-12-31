import { describe, expect, it } from 'vitest';
import { samePaper, textFacts } from '../../src/server/archive/duplicates.js';

/** An invented invoice; every detail can be another one. */
const invoice = (o: Partial<Record<'name' | 'date' | 'month' | 'number' | 'amount', string>> = {}) => {
  const v = { name: 'Herrn Peter Beispiel', date: '01.03.2023', month: 'März 2023', number: '88120440', amount: '101,36', ...o };
  return `Nordlicht Energie GmbH
Hafenstraße 4 · 28217 Bremen · Tel. 0421 5550120
${v.name}
Musterweg 12
28195 Bremen
Bremen, ${v.date}
Ihre Stromrechnung für ${v.month}
Kundennummer: 40118822
Rechnungsnummer: ${v.number}
Guten Tag,
für den genannten Zeitraum berechnen wir Ihnen den folgenden Verbrauch. Bitte überweisen Sie
den Betrag innerhalb von 14 Tagen auf das unten genannte Konto.
Grundpreis 11,90
Gesamtbetrag ${v.amount} EUR
Vielen Dank für Ihr Vertrauen. Fragen zu Ihrer Rechnung beantwortet unser Kundenservice.
IBAN DE12 2905 0101 0011 2233 44 · Amtsgericht Bremen HRB 20417`;
};

const same = (a: string, b: string, isWord?: (w: string) => boolean) => samePaper(textFacts(a), textFacts(b), isWord) !== null;

describe('the same paper scanned twice', () => {
  it('is found in spite of reading errors, other line breaks and a stamp', () => {
    const read = invoice()
      .replace('Rechnung ', 'Rechnunq ')
      .replace('Herrn', 'Herm')
      .replace('Musterweg', 'Mustenweg')
      .replace('Beispiel', 'Belspiel')
      .replace('DE12 2905 0101 0011 2233 44', 'DE12290501010011223344')
      .replace(/\n(?=den Betrag)/, ' ');
    expect(same(invoice(), read)).toBe(true);
    expect(same(invoice(), `Eingegangen\n${read}`)).toBe(true);
  });

  it('knows a day in any spelling', () => {
    expect([...textFacts('12.03.2024, 12. März 2024, 2024-03-12, 12/03/24, 12 March 2024').dates]).toEqual(['2024-03-12']);
    expect([...textFacts('Lohn Mai 2024, 05/2024, Miete Juni').dates].sort()).toEqual(['--06', '2024-05']);
    expect([...textFacts('1.234,56 EUR und 1 234,56').amounts]).toEqual(['123456']);
  });
});

describe('almost the same letter', () => {
  it.each([
    ['day', { date: '03.04.2023' }],
    ['month', { month: 'April 2023' }],
    ['number', { number: '88120441' }],
    ['amount', { amount: '104,36' }],
    ['family member', { name: 'Frau Petra Beispiel' }],
    ['name nobody else has', { name: 'Herrn Zbigniew Beispiel' }],
  ])('is no duplicate with another %s', (_, change) => {
    expect(same(invoice(), invoice(change), (w) => w !== 'zbigniew')).toBe(false);
  });

  it('is no duplicate when the name is somewhere else in the text, too', () => {
    const more = '\nUnser Büro in der Petersenstraße und Petra Muster helfen gern.';
    expect(same(invoice() + more, invoice({ name: 'Frau Petra Beispiel' }) + more)).toBe(false);
  });

  it('is no duplicate with another name in a long text', () => {
    const letters = 'abcdefghikmnoprstuvz';
    const long = Array.from(
      { length: 900 },
      (_, i) => `wort${letters[i % 20]}${letters[Math.floor(i / 20) % 20]}${letters[Math.floor(i / 400)]}`,
    ).join(' ');
    expect(same(`${invoice()}\n${long}`, `${invoice()}\n${long}`)).toBe(true);
    expect(same(`${invoice()}\n${long}`, `${invoice({ name: 'Frau Petra Beispiel' })}\n${long}`)).toBe(false);
  });

  it('is no duplicate when only one form was dated', () => {
    expect(same(invoice(), `${invoice()}\nUnterschrieben am 09.05.2023`)).toBe(false);
  });
});

describe('too little to tell', () => {
  it('is never reported: few words, or a text without a day or values', () => {
    expect(same('Quittung 12,50 EUR 01.03.2023', 'Quittung 12,50 EUR 01.03.2023')).toBe(false);
    const terms = invoice()
      .replace(/[\d.,]+/g, '')
      .replace('März', '');
    expect(same(terms, terms)).toBe(false);
  });
});
