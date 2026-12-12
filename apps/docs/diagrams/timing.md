# Timing

A timing diagram shows digital signals over time, one lane per signal. A
`timing` panel reads [WaveDrom](https://wavedrom.com) wave characters, so a
WaveDrom `wave` string pastes as it is.

```yuhwa
timing spi "SPI write" {
  clk: p.......
  cs [#f43f5e]: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  miso: z.......
  ---
  ready: 0...1...
  marker 3: start
}
```

Each lane is `name: wave`, one character per step. All lanes share one time
grid with a step number and a faint dashed line at every step.

## Syntax

| line                    | draws                                                |
| ----------------------- | ---------------------------------------------------- |
| `clk: p...`             | a lane: the name, then the wave                      |
| `cs [red]: 10..`        | a colored lane (else it takes the theme accent)      |
| `bus: x=.=. \| A, B`    | labels for the data segments, in order, after a `\|` |
| `"bus: ready": 01`      | a quoted name, when it holds a `:`                   |
| `---`                   | a gap with a line between two groups of lanes        |
| `marker 3: label`       | a dashed line at step 3, with the label on top       |
| `marker 3: label [red]` | a colored marker                                     |

### Wave characters

| character  | step                                                    |
| ---------- | ------------------------------------------------------- |
| `p`        | a clock period that starts with a rising edge           |
| `n`        | a clock period that starts with a falling edge          |
| `P`, `N`   | the same, with an arrow on the edge                     |
| `0`, `1`   | low, high                                               |
| `l`, `h`   | low, high, with a vertical edge instead of a slope      |
| `x`        | unknown: a hatched bus                                  |
| `z`        | high impedance: a line in the middle                    |
| `=`        | a new data segment, in the lane's color                 |
| `2` to `9` | a new data segment in a color name                      |
| `.`        | the step before, again (a clock repeats its period)     |
| `\|`       | the step before, again, with a break mark drawn over it |

A wave that starts with `.` starts unknown. An unknown character warns and
repeats the step before. Two `=` in a row are two segments; write `=.` for one
segment two steps long.

Labels follow the wave after a blank and a `|`; a `|` with no blank before it
is part of the wave. Quote a label with a comma: `| "a, b", c`.

## Examples

### I2C start condition

```yuhwa
timing i2c "I2C start" {
  step: 1.5

  SCL: 1..p....1
  SDA: 1.0..=.=.. | A6, R/W
  marker 1: start
  marker 8: ack [#10b981]
}
```

### A clock divider

```yuhwa
timing div "Clock divider" {
  ticks: hide

  clk: P.......
  "clk / 2": 10101010
  "clk / 4": 1.0.1.0.
  ---
  count: 2.3.4.5. | 0, 1, 2, 3
}
```

A `p` clock takes one step per period. Write slower clocks as levels:
`10101010` for half the speed, `1.0.1.0.` for a quarter.

### Bus states

```yuhwa
timing bus "Bus states" {
  data: x.=.|.z.3.x | idle, 0x2A
  oe: 0.1....0..
  we: h..l.h....
}
```

## Header props

| prop    | values         | default |
| ------- | -------------- | ------- |
| `step`  | a number       | `1`     |
| `ticks` | `show`, `hide` | `show`  |

`step` multiplies the width of one step.

## Editing

The `size` handle at the bottom-right corner: `div size by 80 40` widens the
steps so the panel grows by 80, and adds 40 of spacing between lanes in all.

Drag a marker's handle sideways to move it to the nearest whole step, written
into its `marker N` line. Drag a lane's handle at its name up or down to move
it past the others; `---` gaps stay put.

The visual editor lists each lane (name, wave, data labels) and each marker
(label, step). Lanes move up and down, and `+ lane` adds one at the end.
