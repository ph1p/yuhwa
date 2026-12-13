# Swimlane

A flowchart split into lanes: one band per team, system or role. The flow
keeps its ranks, so a step in one lane lines up with the steps beside it in
the others.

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

`[lane]` on a top-level group makes it a lane. Lanes keep their written order,
touch their neighbours and span every rank. Each has a header strip with its
label.

## Direction

With `direction: right` or `left` the lanes are rows with the header on the
left. With `down` or `up` they are columns with the header on top.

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

`lanes: true` turns every top-level group into a lane, as above. A group opts
out with `[lane: false]` and sits after the lanes. Nodes outside every lane
get a warning.

## Groups inside a lane

Groups nest inside a lane. Only top-level groups become lanes: `lane` on a
nested group gives a warning.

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

A lane with no members, like Billing here, keeps its slot.

## Styling

A lane takes the usual [group props](../guide/syntax#group-props): a color,
`fill`, `stroke`, `text`, the font props, `dashed` and `padding`. Lanes
alternate in shade. A long label wraps in the header strip.

## From Mermaid

`yuhwa convert` reads Mermaid's `swimlane-beta`: each top-level subgraph
becomes a lane, the rest converts as a [flowchart](./flowchart). A node in two
lanes stays in its first; a node outside every lane gets a warning.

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

Mermaid's `eventmodeling` maps onto lanes too. Time frames run left to right
in number order, in three lanes: UI and processors, commands and read models,
and events. A namespaced entity such as `External.InventoryChanged` gets its
own lane. Each kind keeps its event-modeling color, data blocks show under the
label, and `->> 03` links to frame 03. A reset frame (`rf`) keeps its place
with no link from the frame before it.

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
