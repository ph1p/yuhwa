# Swimlane

A flowchart split into lanes: truee band per team, system or role, running
across the whole diagram. The flow keeps its ranks, so a step in one lane
lines up with the steps beside it in the others.

```yuhwa
title: Order to cash
direction: right

group sales "Sales" {
  lane: true
  color: #3b82f6

  lead "New lead"
  offer "Send offer"
  won "Deal won" [#10b981]
}
group finance "Finance" {
  lane: true
  color: #f59e0b

  check "Credit check" [diamond]
  invoice "Invoice"
}
group warehouse "Warehouse" {
  lane: true
  color: #14b8a6

  pick "Pick & pack"
  ship "Ship"
}

lead -> check -> offer -> won -> pick -> ship -> invoice
check -> lead: rejected [dashed]
```

`[lane]` on a top-level group makes it a lane. Lanes keep the order they
were written in, touch their neighbours and span every rank, so an edge from
one lane to another only ever crosses lane borders. Each lane carries its
label in a header strip.

## Direction

With `direction: right` (or `left`) the lanes are rows and the header sits
on the left. With `direction: down` (or `up`) they are columns with the
header on top.

```yuhwa
direction: down
lanes: true

group customer "Customer" {
  order "Place order"
  receive "Receive parcel"
}
group shop "Shop" {
  pay "Take payment"
  pack "Pack"
}
group carrier "Carrier" {
  deliver "Deliver"
}

order -> pay -> pack -> deliver -> receive
```

## Every group at once

`lanes: true` turns every top-level group into a lane, as above. A single group
opts out with `[lane: false]`; it then sits after the lanes like any node
outside them. Nodes outside every lane get a warning, since they have no
band of their own.

## Groups inside a lane

Groups nest inside a lane as anywhere else. Only top-level groups become
lanes: `lane` on a nested group gives a warning.

```yuhwa
direction: right
lanes: true

group customer "Customer" {
  request "Request service"
  answer "Get answer" [pill]
}
group support "Support" {
  triage "Triage" [diamond]
  group tier2 "Second line" [dashed] {
    investigate "Investigate"
    fix "Fix"
  }
}
group billing "Billing" {
}

request -> triage
triage -> answer: known issue
triage -> investigate -> fix -> answer
```

A lane with no members, like Billing here, keeps its slot, so the lanes do
not shift while a process is still being drawn.

## Styling

A lane takes the usual [group props](../guide/syntax#group-props): a colour,
`fill`, `stroke`, `text`, the font props, `dashed` and `padding`. Lanes
alternate in shade to keep neighbours apart. A long label wraps inside the
header strip.

## From Mermaid

`yuhwa convert` reads Mermaid's `swimlane-beta`: each top-level subgraph
becomes a lane and everything else converts as a [flowchart](./flowchart).
A node that Mermaid puts in two lanes stays in its first one, and a node
outside every lane gets a warning.

```mermaid
swimlane-beta LR
  subgraph Customer
    request[Request service]
  end
  subgraph Support
    triage{Triage}
  end
  request --> triage
```

Mermaid's `eventmodeling` diagram maps onto lanes too. Its time frames run
left to right in number order, in three lanes: UI and processors, commands
and read models, and events. A namespaced entity such as
`External.InventoryChanged` gets a lane of its own. Each kind keeps its
event-modeling colour, data blocks show under the label, and `->> 03` adds a
link to frame 03. A reset frame (`rf`) keeps its place on the timeline without
a link from the frame before it.

```mermaid
eventmodeling
tf 01 ui CartUI
tf 02 cmd AddItem { description: string, price: number }
tf 03 evt ItemAdded
tf 04 rmo CartItems
rf 05 evt External.InventoryChanged
tf 06 pcr InventoryTranslator ->> 04
```

converts to

```yuhwa
direction: right
lanes: true

.ui [color: #64748b]
.pcr [color: #8b5cf6, shape: hexagon]
.cmd [color: #3b82f6]
.rmo [color: #10b981]
.evt [color: #f97316]

group ui "UI / Automation" {
  f01 "CartUI" .ui
  f06 "InventoryTranslator" .pcr
}
group cmd "Commands / Read models" {
  f02 "AddItem" .cmd [sub: "description: string, price: number"]
  f04 "CartItems" .rmo
}
group evt "Events" {
  f03 "ItemAdded" .evt
}
group External_evt "External: Events" {
  f05 "InventoryChanged" .evt
}

f01 -> f02
f02 -> f03
f03 -> f04
f04 -> f05: [opacity: 0]
f05 -> f06
f06 -> f04
```

Event modeling's `accTitle` and `accDescr` are skipped with a warning, and
data types such as `` `json` `` show as plain text.
