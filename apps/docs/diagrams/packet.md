# Packet

A packet diagram lays out the fields of a protocol header or a register as
rows of bits: each field is a box as wide as the bits it takes, with the bit
numbers above it.

```yuhwa
packet tcp "TCP header without options" {
  0..15: Source port
  16..31: Destination port
  32..63: Sequence number
  64..95: Acknowledgment number
  96..99 [#3b82f6]: Data offset
  100..103: Reserved
  104 [#f59e0b]: CWR
  105 [#f59e0b]: ECE
  106 [#f59e0b]: URG
  107 [#f59e0b]: ACK
  108 [#f59e0b]: PSH
  109 [#f59e0b]: RST
  110 [#f59e0b]: SYN
  111 [#f59e0b]: FIN
  112..127: Window
  128..143: Checksum
  144..159: Urgent pointer
}
```

The fixed header is 20 bytes. TCP options, when present, extend it in 32-bit
words before the payload. [TCP header format in RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.1).

A field is `start..end: label`, `bit: label` for a single bit, or `+N: label`
for the next N bits after the field above. By default, a row holds 32 bits.
A field that runs past the end of a row continues on the next one. Bits no field covers
show as an empty dashed cell. Labels that do not fit shrink, then end in `…`;
a label on a one-bit field stands on its side.

## Syntax

| line                  | meaning                               |
| --------------------- | ------------------------------------- |
| `0..15: Source port`  | bits 0 to 15                          |
| `16: Flag`            | one bit                               |
| `+8: Length`          | the next 8 bits after the field above |
| `0..3 [red]: Version` | a field in a colour                   |
| `0..7: "Type [hex]"`  | quotes keep `[` `]` in the label      |

Fields go in order and must not overlap. Lines starting with `//` are comments.

## Header props

| prop        | values                    | default     |                                                                 |
| ----------- | ------------------------- | ----------- | --------------------------------------------------------------- |
| `bits`      | 1 to 256                  | `32`        | bits per row                                                    |
| `bit-width` | px                        | from `size` | the width of one bit                                            |
| `numbers`   | `fields`, `all`, `none`   | `fields`    | bit numbers at the edges of each field, over every bit, or none |
| `order`     | `ascending`, `descending` | `ascending` | `descending` puts bit 0 on the right of each row                |
| `colors`    | `plain`, `cycle`          | `plain`     | `cycle` gives each field the next series colour                 |

## Editing

Each field has a handle at its last bit. Dragging it makes the field wider or
narrower in whole bits and writes the new range into its line; `+N` fields
after it move along, up to the next field with fixed bits. `udp:source-port
32` in the layout block holds a drag of 32 px that was not written back.

The visual editor lists the fields in the sidebar, each with its label, first
bit, last bit, width in bits and colour. Up and down swap a field with its
neighbour, so each takes the other's bits. Removing a field leaves its bits
empty: a `+N` field after it is rewritten as a range so it stays in place. An
edit that would make fields overlap is refused.

`+ field` under the list adds a field after the last bit, 8 bits wide or up to
the end of its row.

## Examples

### UDP, 16 bits per row

```yuhwa
packet udp "UDP" {
  bits: 16
  colors: cycle
  numbers: all

  +16: Source port
  +16: Destination port
  +16: Length
  +16: Checksum
  64..95: Data
}
```

### A register, high bit first

```yuhwa
theme: dusk

packet ctrl "CTRL register" {
  bits: 8
  order: descending
  bit-width: 44

  0 [#10b981]: EN
  1: IE
  2..3: MODE
  4..6: PRESCALE
  7 [#f43f5e]: RST
}
```

## From Mermaid

`yuhwa convert` reads `packet` and `packet-beta` diagrams: ranges, single
bits, `+N` widths and the title carry over.

```mermaid
packet
title UDP Packet
+16: "Source Port"
+16: "Destination Port"
32..47: "Length"
48..63: "Checksum"
64..95: "Data (variable length)"
```

becomes

```yuhwa no-render
packet udp-packet "UDP Packet" {
  +16: Source Port
  +16: Destination Port
  32..47: Length
  48..63: Checksum
  64..95: Data (variable length)
}
```

Mermaid's `bitsPerRow`, `showBits` and `bitOrder` live in the front matter
config and are not read; set `bits`, `numbers` and `order` on the header
instead.
