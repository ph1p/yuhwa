# Timing

A timing diagram shows digital signals over time: clocks, control lines and
data buses, one lane per signal. A `timing` panel reads the wave characters
of [WaveDrom](https://wavedrom.com), so you can paste a WaveDrom `wave`
string as it is.

```yuhwa
timing spi "SPI write" {
  clk: p.......
  cs [red]: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  miso: z.......
  ---
  ready: 0...1...
  marker 3 "start"
}
```

Each lane is `name: wave`, one character per step. All lanes share one time
grid, with a faint dashed line at every step and the step numbers on top.

## Syntax

| line                     | draws                                                |
| ------------------------ | ---------------------------------------------------- |
| `clk: p...`              | a lane: the name, then the wave                      |
| `cs [red]: 10..`         | a coloured lane (else it takes the theme accent)     |
| `bus: x=.=. \| A, B`     | labels for the data segments, in order, after a `\|` |
| `"bus: ready": 01`       | a quoted name, when it holds a `:`                   |
| `---`                    | a gap with a line between two groups of lanes        |
| `marker 3 "label"`       | a dashed line at step 3, with the label on top       |
| `marker 3 "label" [red]` | a coloured marker                                    |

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
| `=`        | a new data segment, in the lane's colour                |
| `2` to `9` | a new data segment in a palette colour                  |
| `.`        | the step before, again (a clock repeats its period)     |
| `\|`       | the step before, again, with a break mark drawn over it |

A wave that starts with `.` starts unknown. An unknown character gives a
warning and repeats the step before. Two `=` in a row are two segments. Write
`=.` for one segment two steps long. A label with a comma goes in quotes:
`| "a, b", c`.

The labels follow the wave after a blank and a `|`. A `|` with no blank
before it is part of the wave.

## Examples

### I2C start condition

```yuhwa
timing i2c "I2C start" [step: 1.5] {
  SCL: 1..p....1
  SDA: 1.0..=.=.. | A6, R/W
  marker 1 "start"
  marker 8 "ack" [green]
}
```

### A clock divider

```yuhwa
timing div "Clock divider" [ticks: hide] {
  clk: P.......
  "clk / 2": 10101010
  "clk / 4": 1.0.1.0.
  ---
  count: 2.3.4.5. | 0, 1, 2, 3
}
```

A `p` clock takes one step per period. A slower clock on the same grid is
written with levels: `10101010` for half the speed, `1.0.1.0.` for a quarter.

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

A timing panel has a `size` handle at its bottom-right corner. `div:size 80
40` makes the steps wider so that the panel grows by 80, and spaces the lanes
by 40 in all.

Each marker has a handle at the top of its line. Dragging it sideways moves
the marker to the nearest whole step and writes that step into its `marker N`
line. Each lane has a handle at its name: dragging it up or down moves the
lane past the others. `---` gaps stay where they are.

The visual editor lists each lane with its name, wave and data labels, and
each marker with its label and step. Lanes move up and down, and `+ lane` adds
a new one after the last lane.
