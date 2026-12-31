# One branded frame for every mail

## Why

Tim's rule: every mail an app or its hosted edition sends is in the brand's design. Until now some mails had bare HTML and some only text.

## What Changes

- `mailHtml` (`src/server/mail/html.ts`) turns the text part of any mail into the frame: logo and name on the rail colour, subject as title, text on a white sheet, light and dark.
- A line that is only a link into the app becomes a button. A message written by a person keeps its words and has no button.
- The texts of invitation, password reset and task name the button ("Passwort festlegen: …").

## Impact

Specs: `communication`. Taken from OpenBetreuung (4c0efa9); logo and the own-address rule from OpenHACCP. An app changes the colour table, the two font lines and `logo-mail.png`.
