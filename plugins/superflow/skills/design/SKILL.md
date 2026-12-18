---
name: design
description: Designs the screens of a spec (states, visual direction, tokens, WCAG 2.2 AA by default) and writes them into the spec's Design section, using impeccable or frontend-design when installed.
disable-model-invocation: true
argument-hint: "<spec path>"
---

# Design the screens of a spec

Spec: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue
with guessed values. Keep `paths.specs`, `docs.index` and `languages.docs` in mind.

This skill writes only the spec: its `## Design` section and, for an accepted or in-progress spec,
its status line. No code, no component, no stylesheet, no install. No spec path given, or the file
does not exist: say so and stop; a feature without a spec starts with `/superflow:specify`.

## 1. Read the context

- The spec: goal, acceptance criteria, non-goals; the screens and flows they imply.
- Design context the project already has, and keep to it: `DESIGN.md`, `PRODUCT.md`, a design system
  or tokens (CSS custom properties, the Tailwind theme, a tokens file), `components.json` (shadcn),
  existing screens of the same kind.
- Tools, used only when installed (look first; never install): the `frontend-design` skill (follow
  its guidance for the visual direction), `impeccable` (`impeccable detect --json` on the existing
  UI, counts by rule, so the design avoids what it flags; its `DESIGN.md` format when the project
  uses it), the shadcn skill when `components.json` exists. Not installed: say so in the reply and
  work from this skill alone.
- The spec is accepted or in progress (its status line): ask once with `AskUserQuestion` whether to
  add the design (recommended: yes); a changed spec goes back to draft so it is accepted again (an
  in-progress one keeps its note: `draft (was in progress: <note>)`). No: stop. Without
  `AskUserQuestion` (a headless run), ask it as text the same way and end the turn.

## 2. Screens and states

List every screen or view the criteria touch. For each, the states it can be in, each with what the
user sees and can do: empty, loading, partial, success, error (with how to recover), no permission,
and offline or slow where data comes from a network. A state the spec does not mention but the code
will meet is added here and named as an assumption.

## 3. Visual direction

- An existing design context wins: state which parts it fixes and design within them.
- Without one, propose two short directions (a sentence each: mood, density, one reference) and ask
  once with `AskUserQuestion`, the recommended one first, labelled "(Recommended)" (without the
  tool, take the recommended one and name it as an assumption).
- Responsive by default: the smallest width first, then where the layout changes.

## 4. Tokens

A compact plan, before any code exists:
- colours: a few named roles (background, surface, text, muted text, primary, danger, focus), each
  with its value and the contrast it reaches (text at least 4.5:1, large text and UI parts at least
  3:1);
- type: roles (display, heading, body, small, mono) with size, weight and line height;
- spacing and radius: one scale;
- motion: durations and easing, and what changes under `prefers-reduced-motion`.
Reuse the project's tokens by name where they exist; a new token says why.

## 5. Accessibility floor (WCAG 2.2 AA unless the spec sets more)

Keyboard path through every flow in a sensible order; a visible focus style that is not hidden by
sticky parts (2.4.11); targets at least 24 by 24 CSS px (2.5.8); a label for every field and a name
for every button; errors that say what went wrong and how to fix it, announced to screen readers;
no information by colour alone; no drag-only action (2.5.7); text that survives 200% zoom.

## 6. Copy

A button says what happens ("Save draft", not "OK"), and the same verb carries through the flow.
Errors say how to fix. Empty states say what to do first. Copy in the project's UI language.

## 7. Write it into the spec

Update the spec's `## Design` section in place, keeping the lines the user wrote there (ask before
removing one), or add it after the acceptance criteria. Keep the rest of the spec as it is (an
accepted or in-progress spec: set its status to draft, as agreed in step 1):

```
## Design
Context: <design system and tools used, or "none: this section sets the direction">
### Screens
| Screen | State | What the user sees | What they can do |
### Direction
<two or three sentences>
### Tokens
| Role | Value | Note (contrast, use) |
### Accessibility
<the floor above, plus what this feature needs beyond it>
### Copy
<key labels and messages>
### Assumptions
1. <state or choice the spec did not settle>
```

New acceptance criteria the design implies (a state that must be shown, a keyboard path) go to the
end of the Design section as proposals; the user moves them into the criteria.

## 8. Reply

```
Spec: <path>   Screens: <n>   States: <n>   Tokens: <n new>, <n reused>
Tools: <frontend-design | impeccable | shadcn | none installed>
Proposed criteria: <n>   Status: <unchanged | set to draft>
```

**Next step:** accept the spec once the design reads right, then build its first task.
Prompt: `/superflow:build <spec path> <first task id>`
