# Git

A branch history, drawn the way people sketch it on a whiteboard: one lane
per branch, tags above the commits, merges as filled dots.

```yuhwa
git flow "Release flow" {
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  commit oauth
  checkout main
  commit fix typo
  branch fix/cache [#f59e0b]
  commit cache headers
  checkout main
  merge fix/cache [tag: v0.1.1]
  merge feature/login [tag: v0.2.0]
}
```

| line                                  | meaning                                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `commit message [props]`              | a commit on the current branch                                                                            |
| `branch name [from X] [props]`        | create a branch and switch to it; `X` is a branch, a commit id or a tag (default: the current commit)     |
| `checkout -b name` / `switch -c name` | the same as `branch name`                                                                                 |
| `checkout name` / `switch name`       | switch to an existing branch                                                                              |
| `merge X message [props]`             | a merge commit with two parents: `X` is a branch, a commit id or a tag; the message defaults to `Merge X` |
| `cherry-pick X message [props]`       | copy commit `X` (id, tag or branch head) onto the current branch                                          |
| `tag v1`                              | tag the current commit                                                                                    |

A message is plain text and can be left out. Quote it only when it starts
with a quote or holds `[`, `]` or ` //`.

Commit and merge props:

| prop                              | result                                                                      |
| --------------------------------- | --------------------------------------------------------------------------- |
| `tag: v1`                         | a tag pill above the commit                                                 |
| `id: a1b2c3`                      | names the commit for `from` and `cherry-pick`; shown with `direction: down` |
| `type: highlight` / `[highlight]` | a filled square, for the commit that matters                                |
| `type: reverse` / `[reverse]`     | a crossed circle, for a revert                                              |
| a colour, like `[red]`            | colour of this commit                                                       |

Branch props: a colour, `label: "1.x"` (shown instead of the name) and
`order: 2` (moves the lane; lanes otherwise follow creation order).

A cherry-picked commit is drawn as a dashed circle, with a dashed line back to
the original. Picking a commit onto the branch it is already on gives a
warning, as does a commit id used twice. History starts on `main`.

```yuhwa
git hotfix "Hotfix on a release branch" {
  commit v1.0 [tag: v1.0]
  commit new api
  checkout -b feature/search
  commit search ui
  checkout main
  commit fix auth [id: fix, highlight, tag: v1.1]
  merge feature/search [tag: v1.2]
  branch release/1.0 from v1.0 [label: "1.0.x", #f59e0b]
  cherry-pick fix [tag: v1.0.1]
}
```

| header prop        | result                                                                           |
| ------------------ | -------------------------------------------------------------------------------- |
| `main: trunk`      | name of the first branch                                                         |
| `direction: down`  | top to bottom, with branch names at their heads                                  |
| `direction: right` | left to right (default)                                                          |
| `direction: left`  | right to left, newest first, with the lane names on the right                    |
| `direction: up`    | bottom to top, newest on top like `git log --graph`; what `yuhwa from git` draws |

```yuhwa
theme: midnight

git log "git log --graph" {
  direction: up
  main: trunk

  commit initial import [id: 1a2b3c]
  branch api
  commit add /orders [id: 4d5e6f]
  checkout trunk
  commit ci: cache deps [id: 7a8b9c]
  checkout api
  commit validate body [id: 0d1e2f]
  checkout trunk
  merge api [id: 3a4b5c, tag: v2.0]
}
```

## Adjusting the layout

When a line lands in the wrong place, move it. Select the panel in the
[visual editor](../guide/editor#moving-things) and drag its handles, or write the
offsets into the `layout` block by hand. Each line nudges one part of the
history by a distance along the axis that part moves on, so a nudge keeps
its meaning when you switch `direction`. Positive moves right on the time
axis (down with `direction: down`) and away from `main` across it. With `left`
and `up` the time axis runs the other way, and so does a positive nudge on it:

| part                | what moves                                                                                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat`              | the lane of branch `feat`, and every lane after it                                                                                                                                                                    |
| `v1.0`, `fix`, `c3` | one commit, and every commit after it, along the time axis; named by `id`, else its first tag, else its position (`c1` is the first). A branch name wins: a commit with the same id or tag falls back to its position |
| `c5^1`              | the bend into commit `c5` from its parent on another lane (where a branch starts), along the time axis                                                                                                                |
| `c5^2`              | the bend into merge `c5` from the merged branch                                                                                                                                                                       |
| `c5^pick`           | the dashed cherry-pick line to `c5`, in both directions: two numbers, `DX DY`                                                                                                                                         |

```yuhwa
git flow "Release flow" {
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  checkout main
  commit fix typo
  merge feature/login [tag: v0.2.0]
}

layout {
  flow at 0 0
  flow feature/login by 24
  flow c3 by 36
  flow v0.2.0^2 by -24
}
```

`flow at X Y` pins the whole panel, like a node. A panel takes no `size`:
its content decides that. Delete the lines to go back to the automatic
drawing.

## Editing

In the [visual editor](../guide/editor#styling), select the history to list its
branches and commits in the Parts list:

- a commit (`commit`, `merge` or `cherry-pick`): its message, `id`, `tag`,
  type and colour. Renaming an id or tag also renames the `from` and
  `cherry-pick` lines that name it. ↑ ↓ swap it with the commit next to it on
  the same branch, and ✕ removes it with the `tag` lines after it.
- a branch: rename it (its checkouts, merges, `from` and cherry-picks follow),
  its `label`, `order` and colour. `+ commit` adds a commit at its tip; an
  empty branch can be removed.
- `+ commit` with nothing selected adds a commit at the end.

An edit that would change how the rest of the history reads, such as
removing a commit a cherry-pick needs, is not offered.

## Examples

### Git flow

A `develop` branch, a feature branch and a release branch merged both ways.

```yuhwa
git gitflow "Git flow" {
  commit 1.0 [tag: v1.0]
  branch develop [#3b82f6]
  commit start 1.1
  branch feature/cart [#10b981]
  commit cart
  commit tests
  checkout develop
  merge feature/cart
  branch release/1.1 [#f59e0b]
  commit bump version
  checkout main
  merge release/1.1 [tag: v1.1]
  checkout develop
  merge release/1.1
}
```

### Trunk-based

Short branches, merged the same day.

```yuhwa
theme: pastel

git trunk "Trunk-based" {
  main: trunk

  commit
  branch a [#8b5cf6]
  commit flag off
  checkout trunk
  merge a
  branch b [#14b8a6]
  commit small fix
  checkout trunk
  merge b
  commit [tag: deploy-42]
}
```

### git log

```yuhwa
theme: terminal

git log "git log --graph --oneline" {
  direction: up

  commit initial import [id: 9fceb02]
  branch release/2.0
  commit bump version [id: 3a1e5d7]
  checkout main
  commit add payments [id: b7c41f0]
  commit fix flaky test [id: 0e8d2a9]
  checkout release/2.0
  commit changelog [id: 6d2f3b1, tag: v2.0.0]
  checkout main
  merge release/2.0 [id: c4a9e12]
}
```
