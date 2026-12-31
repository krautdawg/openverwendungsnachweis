import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l5, budget, deadlines, overview and weekly mail. `de` and `en` hold the same keys, all starting with `budget.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const budgetTexts = laneTexts({
  de: {
    'budget.mail.subject.one': 'Eine Frist in den nächsten 60 Tagen',
    'budget.mail.subject.many': '{count} Fristen in den nächsten 60 Tagen',
    'budget.mail.hello': 'Hallo {name},',
    'budget.mail.intro': 'das steht in Deinen Förderungen an, berechnet aus den Regeln, die Ihr eingetragen habt:',
    'budget.mail.latest': '{what}: spätestens {day}',
    'budget.mail.on': '{what}: {day}',
    'budget.mail.passed': '{what}: war spätestens am {day}',
    'budget.mail.proof': 'Nachweis abgeben',
    'budget.mail.interim': 'Zwischennachweis abgeben',
    'budget.mail.payout': 'Auszahlung ausgeben',
    'budget.mail.object': 'Ende der Bindung eines Gegenstands',
    'budget.mail.earlier': 'Vielleicht früher: Es fehlt der Tag, an dem das Vorhaben fertig war.',
    'budget.mail.unclear.one': 'Eine weitere Frist lässt sich nicht berechnen, weil eine Angabe fehlt. Welche, steht in der App.',
    'budget.mail.unclear.many': '{count} weitere Fristen lassen sich nicht berechnen, weil Angaben fehlen. Welche, steht in der App.',
    'budget.mail.points': 'Belege mit offenen Punkten:',
    'budget.mail.link': 'Fristen ansehen: {url}',
    'budget.mail.foot': 'Diese Mail zu {organisation} kommt höchstens einmal in der Woche und nur, wenn etwas ansteht. Beträge und Empfänger stehen nur in der App. Wer die Einstellungen ändern darf, schaltet sie dort unter Fördermittel ab.',
  },
  en: {
    'budget.mail.subject.one': 'One deadline in the next 60 days',
    'budget.mail.subject.many': '{count} deadlines in the next 60 days',
    'budget.mail.hello': 'Hello {name},',
    'budget.mail.intro': 'this is coming up in your grants, worked out from the rules you have recorded:',
    'budget.mail.latest': '{what}: {day} at the latest',
    'budget.mail.on': '{what}: {day}',
    'budget.mail.passed': '{what}: was due by {day}',
    'budget.mail.proof': 'File the proof of use',
    'budget.mail.interim': 'File the interim proof',
    'budget.mail.payout': 'Spend the payout',
    'budget.mail.object': 'End of the commitment of an object',
    'budget.mail.earlier': 'Perhaps earlier: the day the project was finished is missing.',
    'budget.mail.unclear.one': 'One more deadline cannot be worked out because a fact is missing. The app says which.',
    'budget.mail.unclear.many': '{count} more deadlines cannot be worked out because facts are missing. The app says which.',
    'budget.mail.points': 'Receipts with open points:',
    'budget.mail.link': 'See the deadlines: {url}',
    'budget.mail.foot': 'This e-mail about {organisation} comes once a week at most, and only when something is due. Amounts and payees stay in the app. Whoever may change the settings can switch it off there under Grants.',
  },
  problems: [
    ['Der Tag liegt vor der Auszahlung.', 'The day is before the payout.'],
    ['Der Tag liegt in der Zukunft.', 'The day is in the future.'],
  ],
});
