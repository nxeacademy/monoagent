# MonoAgent UI Tokens — sampled from Boss's reference (docs/UI_REFERENCE.png)

Sampled 2026-12-05 with PIL from the actual reference pixels (1565×1005) + dominant-colour quantisation.

## Palette (from pixels)
| Token | Value | Source in reference |
|---|---|---|
| bg/app | `#010511` → `#01071C` gradient | dominant colours #010511, #01071C, #010925 |
| bg/panel | `#02112D` | Explorer panel pixel |
| bg/panel-deep | `#01040F` | terminal area pixel |
| bg/topbar | `#00294F` tint over navy | top bar pixel |
| wave/blue | `#051843` / `#041134` | hero wave dominant colours |
| wave/violet | `#0B093D` / `#00154B` | hero lower wave pixels |
| accent/cyan | `#22D3EE` family (glow sampled `#006F86` at logo edge, core is bright cyan) | logo glow / active tab |
| accent/blue | `#1554DD` | model chip pixel |
| accent/green (NVIDIA) | `#009E6A`–`#00C853` family | NVIDIA Core chip / logo ring |
| accent/gold | `#CB8D00` | Add Key chip pixel |
| accent/teal (Send) | `#01A59D` | Send button pixel |
| card tints | blue `#0B2A5B`-ish border, red, amber, emerald — dark navy card bodies `#00091F`–`#121235` with coloured borders/glows | quick-action cards |
| text/primary | `#F2F7FF` | headings (near-white) |
| text/muted | `#8EA2C9` | secondary labels |
| border/neon | cyan/blue `rgba(34,211,238,.45)` with outer glow | panel borders in reference |

## Wave artwork (sampled in the full-surface pass, 2026-12-05)
Brightest pixels scanned across the reference hero region (grid sample):
- Wave crest highlight: `#D8F1FF` / `#BBD7FD` (near-white azure crests)
- Luminous cyan core: `#09FAFE` (brightest band pixel, at hero center-left)
- Azure mid-band: `#8FB8E6`, deep band: `#1554DD` → `#0B3B8F`
- Violet under-wave: `#7C3AED` → `#3B1D8F` → `#00154B`
- Base: `#02112D` → `#01071C` → `#01040F`
Recreated as a layered SVG (`WaveBackground.tsx`): blurred azure mass + violet
under-wave + blurred crest strokes (#09FAFE / #38BDF8 / #7C3AED) + thin bright
crest lines (#D8F1FF, #A78BFA).

## Gradient borders & glow (design-system classes in index.css)
- `.grad-border`: 1px transparent border; fill via `--gb-fill` (default #060F22)
  padding-box; edge = linear-gradient(140deg, cyan .85 → #1554DD .6 → violet .8)
  border-box; glow `0 0 22px -4px rgba(34,211,238,.35)`.
- Variants: `.grad-border-green` (emerald edge/glow), `.grad-border-gold`
  (#F5C542→#CB8D00), `.grad-border-rose`, `.grad-border-violet`.
- Quick-action cards use per-card gradient borders (cyan/rose/gold/emerald)
  with matching `0 0 16px -4px` glows.
- Monaco theme `monoagent-neon`: bg #050D1F, cursor #09FAFE, keywords #A78BFA,
  functions/types #7DD3FC, strings #7EE2A8, numbers #F5C542, comments #5F74A3.

## Shape & effects
- Panels: rounded-2xl, 1px neon cyan/blue borders, subtle outer glow shadows.
- Logo: rounded-square tile, cyan→green glowing ring, `</>` glyph.
- Buttons: gradient fills (blue for primary file actions, violet for folder, teal for Send), pill chips for modes (AutoPilot / Code active-cyan / Diff Review / Preview).
- Hero (empty editor): deep-navy panel with flowing blue→violet wave gradients, centred glowing logo tile, "MONOAGENT Studio" title, two gradient CTAs, shortcut hints row.
- Quick-action cards (chat empty state): 2×2 grid, each with coloured icon/title (blue Build, rose Bug Hunter, amber Architect, emerald Test), description, mono command chip (/build /fix /architect /test), chevron.
- Status bar: near-black navy strip, green health dot/text, mono micro-labels.

## Where applied in code
- `src/renderer/src/index.css`: body gradient, `.glass-panel` neon border/glow, scrollbar, selection.
- `App.tsx`: root background gradient.
- `ActivityBar.tsx`: active item cyan glow.
- `EditorView.tsx` empty state: wave hero + logo tile + gradient CTAs (Create File blue, Open Folder violet).
- `ChatEmptyState.tsx`: glowing green-ring logo, NVIDIA/gold chips row, 2×2 quick-action cards, pill row — all actions wired to real prompts/folder dialog.
- `ChatComposer.tsx`: teal gradient Send button.
- `CommandCenterPanel.tsx`: card borders cyan-tinted to match.
