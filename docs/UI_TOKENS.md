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
