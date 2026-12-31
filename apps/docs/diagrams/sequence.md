# Sequence

A sequence diagram shows who talks to whom, in what order: one lifeline per
participant, one message per arrow, top to bottom.

```yuhwa
sequence login "Sign in" {
  numbered: true

  actor user "Customer" [#8b5cf6]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row
  note api: compares the **bcrypt** hash
  --- session ---
  api --> web: 200 + cookie
  web -> web: store token
}
```

## Syntax

```yuhwa no-render
sequence id "Title" {
  numbered: true

  participant api "API" [#3b82f6]   // declare to set label, color or order
  actor user "Customer"                // rounded, for people
  participant web, db                  // order only
  user -> web: message                 // solid
  web --> user: reply                  // dashed
  web ..> db: async                    // dotted
  web => api: important                // thick
  api -> db: write [#f59e0b]              // a color tints one message
  db --> api: rows [stroke-width: 2, head: open] // edge props style one message
  api -> api: self call
  note api: text over one participant
  note web, db: text across several
  --- section ---
}
```

Participants appear in order of first use unless declared. `numbered` numbers
every message. A color in brackets colors a message or note: `a -> b: retry
[#f43f5e]`, `note api: slow [#f59e0b]`, or `a -> b: [red]` without text.
Messages also take the edge props `stroke-width`, `style: solid | dashed |
dotted` (or `dashed`, `dotted`), `thick` and `head: arrow | open | none`:
`a -> b: audit [red, dotted, head: open]`. Message text takes inline markup:
`**bold**`, `*italic*`, `` `code` `` and style spans like `{red, bold | text}`
([text](../guide/syntax.md#text)).

Use double quotes to keep a trailing `[red]` or a literal `//` in message or
note text, as in `note api: "cache // staging [red]"`. The outer quotes
delimit the text. Inside them, write `\"` for a quote and `\\` for a backslash.

Header props: `lifeline: <color>`, `lifeline-style: dashed | dotted | solid`
(default `dashed`), and `edge-color` and `edge-width` for every message.

To make room, nudge a part in the `layout` block or drag its handle in the
[visual editor](../guide/editor#moving-things). A participant name widens the
gap to its left; `m3`, `note1` and `d1` (third message, first note, first `---`
divider) add space above that row:

```yuhwa no-render
layout {
  login api by 40
  login m3 by 24
}
```

## Editing

The [visual editor](../guide/editor) lists every participant, message, note
and divider in its sidebar:

- a participant: label, type (`participant` or `actor`), color and order.
  Moving one writes or moves a `participant` line. `+` adds a message from it;
  the panel's `+` adds a participant. A participant can be removed only when
  no message or note names it.
- a message: text, arrow (`->`, `-->`, `..>`, `=>`), from, to and color. `+`
  adds a message after it.
- a note: text, the participant it sits over and, for a note across several,
  the one it reaches `to`.
- a divider: text.

Messages, notes and dividers move up and down past each other.

## Examples

### OAuth sign-in

```yuhwa
theme: pastel

sequence oauth "Sign in with GitHub" {
  numbered: true

  actor user "User" [#8b5cf6]
  participant app "App"
  participant gh "GitHub" [#64748b]
  user -> app: click sign in
  app --> user: redirect to GitHub
  user -> gh: authorize the app
  gh --> app: callback with a code
  app -> gh: exchange the code
  gh --> app: access token
  note app: stores the token **encrypted**
  --- later ---
  app -> gh: GET /user [#3b82f6]
  gh --> app: profile
}
```

### Background job

```yuhwa
theme: midnight

sequence job "Resize an upload" {
  lifeline-style: dotted

  participant api "API" [#3b82f6]
  participant q "Queue" [#f59e0b]
  participant w "Worker" [#10b981]
  api ..> q: enqueue resize
  q ..> w: deliver
  w -> w: resize to 3 sizes
  w -> api: done [dotted, head: open]
  w => q: ack
  note q, w: retried 3 times on failure [#f59e0b]
}
```

### Next to the architecture

A graph for the parts, a panel for the conversation between them:

```yuhwa
title: Checkout
web "Web" [#3b82f6] -> api "API" [#3b82f6] -> psp "Payments" [#10b981]

sequence pay "Pay" {
  participant web, api, psp
  web -> api: POST /checkout
  api -> psp: charge 49 €
  psp --> api: ok
  api --> web: receipt
}
```
