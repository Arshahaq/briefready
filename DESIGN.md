# BriefReady design system

## Direction

Professional, warm, confident, and practical. BriefReady should feel like a real work platform where clients can make clear decisions and freelancers can quickly evaluate opportunities. Keep the existing paper-and-ink foundation, but apply it consistently across public, client, and freelancer screens.

The selected Awesome Design Skills source is **Professional**. Its supplied `SKILL.md` describes an electronics shop with yellow and black colors; those product-specific details do not fit BriefReady, so this project uses the system's business-ready hierarchy, concise writing, consistent tokens, and accessibility rules while retaining BriefReady's existing identity.

## Palette and typography

| Token | Value | Use |
| --- | --- | --- |
| Paper | `#f7f6f1` | Page background |
| Surface | `#ffffff` | Forms, panels, and cards |
| Ink | `#1d2025` | Primary text and strong surfaces |
| Soft | `#535963` | Secondary text |
| Line | `#d9d6cc` | Dividers and borders |
| Blue | `#1c46d9` | Primary action and focus |
| Teal | `#0a6e62` | Confirmed/success state |
| Amber | `#8a5200` | Attention and unresolved state |
| Red | `#a92a1f` | Destructive/error state |

Use Geist Sans for body copy and Space Grotesk for headings. Keep Permanent Marker to the single existing landing-page accent. Use a compact mobile-first type scale, readable line lengths, and the existing 4/8/12/16/24/32 spacing rhythm.

## Layout and components

- Center content in a fluid container with 16px minimum mobile gutters; use a restrained 12-column desktop grid.
- Use clear page titles, one primary action per section, explicit status text, and concise supporting copy.
- Cards have white surfaces, thin neutral borders, and small shadows only where they improve grouping. Avoid oversized rounded panels.
- Buttons and inputs are at least 44px high. Every control has default, hover, focus-visible, disabled/loading, and error behavior as applicable.
- Client navigation prioritizes projects and proposals. Freelancer navigation prioritizes discovery, profile, and active work.
- Use Lucide icons with a single stroke style; pair status color with visible text or shape.
- Empty states explain what is missing and provide a useful next action. Demo records, if added, must be visibly labelled.

## Accessibility and responsive rules

- Semantic landmarks, heading order, labels, keyboard operation, skip link, and visible focus are required.
- Text contrast must meet WCAG 2.2 AA; never use color as the only state indicator.
- Support 360px, 390px, tablet, and desktop widths without horizontal page overflow.
- Respect `prefers-reduced-motion`; keep motion short and tied to feedback.
- Announce async form results with accessible status/error text and retain user input after a failure.

## Content rules

Use direct client-facing terms: “your project”, “your request”, “clarify your requirements”, and “publish your project”. AI presents suggestions for the client to decide; it does not judge the client. Never invent customers, marketplace counts, outcomes, or online presence.

## QA checklist

- Check page and form layout at 360px, 390px, tablet, and desktop.
- Verify keyboard focus, labels, contrast, reduced motion, and readable error/status feedback.
- Verify buttons and links have real behavior, including loading and empty states.
- Verify no fabricated metrics, fake links, or unlabelled demo content appear.
