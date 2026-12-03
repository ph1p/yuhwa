# Packet

A packet diagram lays out the fields of a protocol header or a register as
rows of bits: each field is a box as wide as the bits it takes, with the bit
numbers above it.

```yuhwa
packet tcp "TCP header" {
  0-15: Source port
  16-31: Destination port
  32-63: Sequence number
  64-95: Acknowledgment number
  96-99 [blue]: Data offset
  100-105: Reserved
  106 [amber]: URG
  107 [amber]: ACK
  108 [amber]: PSH
  109 [amber]: RST
  110 [amber]: SYN
  111 [amber]: FIN
  112-127: Window
  128-143: Checksum
  144-159: Urgent pointer
  160-191: Options
  192-255 [green]: Data (variable length)
}
```

A field is `start-end: label`, `bit: label` for a single bit, or `+N: label`
for the next N bits after the field above. A row holds 32 bits; a field that
runs past the end of a row continues on the next one. Bits no field covers
show as an empty dashed cell. Labels that do not fit shrink, then end in `…`;
a label on a one-bit field stands on its side.

## Syntax

| line                 | meaning                               |
| -------------------- | ------------------------------------- |
| `0-15: Source port`  | bits 0 to 15                          |
| `16: Flag`           | one bit                               |
| `+8: Length`         | the next 8 bits after the field above |
| `0-3 [red]: Version` | a field in a colour                   |
| `0-7: "Type [hex]"`  | quotes keep `[` `]` in the label      |

Fields go in order and must not overlap. Lines starting with `//` are comments.

## Header props

| prop        | values                    | default     |                                                                 |
| ----------- | ------------------------- | ----------- | --------------------------------------------------------------- |
| `bits`      | 1 to 256                  | `32`        | bits per row                                                    |
| `bit-width` | px                        | from `size` | the width of one bit                                            |
| `numbers`   | `fields`, `all`, `none`   | `fields`    | bit numbers at the edges of each field, over every bit, or none |
| `order`     | `ascending`, `descending` | `ascending` | `descending` puts bit 0 on the right of each row                |
| `colors`    | `plain`, `cycle`          | `plain`     | `cycle` gives each field the next palette colour                |

## Examples

### UDP, 16 bits per row

```yuhwa
packet udp "UDP" [bits: 16, colors: cycle, numbers: all] {
  +16: Source port
  +16: Destination port
  +16: Length
  +16: Checksum
  64-95: Data
}
```

### A register, high bit first

```yuhwa
theme: dusk

packet ctrl "CTRL register" [bits: 8, order: descending, bit-width: 44] {
  0 [green]: EN
  1: IE
  2-3: MODE
  4-6: PRESCALE
  7 [red]: RST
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
32-47: "Length"
48-63: "Checksum"
64-95: "Data (variable length)"
```

becomes

```yuhwa no-render
packet udp-packet "UDP Packet" {
  +16: Source Port
  +16: Destination Port
  32-47: Length
  48-63: Checksum
  64-95: Data (variable length)
}
```

Mermaid's `bitsPerRow`, `showBits` and `bitOrder` live in the front matter
config and are not read; set `bits`, `numbers` and `order` on the header
instead.
