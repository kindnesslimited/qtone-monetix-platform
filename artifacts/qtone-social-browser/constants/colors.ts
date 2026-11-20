/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    // Legacy aliases (kept for backward compatibility)
    text: '#362015',
    tint: '#6f4730',

    // Core surfaces
    background: '#352015',
    foreground: '#fffaf3',

    // Cards / elevated surfaces
    card: '#482d20',
    cardForeground: '#fffaf3',

    // Primary action color (buttons, links, active states)
    primary: '#dbc4a2',
    primaryForeground: '#352015',

    // Secondary / less-emphasis interactive surfaces
    secondary: '#593727',
    secondaryForeground: '#fffaf3',

    // Muted / subdued elements (dividers, timestamps, placeholders)
    muted: '#593727',
    mutedForeground: '#e0cdbb',

    // Accent highlights (badges, selected items, focus rings)
    accent: '#6c4530',
    accentForeground: '#fffaf3',

    // Destructive actions (delete, error states)
    destructive: '#ef4444',
    destructiveForeground: '#ffffff',

    // Borders and input outlines
    border: '#89664f',
    input: '#89664f',
  },
  monetix: {
    background: '#10251d',
    foreground: '#f3f8f4',
    surface: '#18372a',
    border: '#37634d',
  },

  // Border radius (in px). Sync from the sibling web artifact's --radius
  // CSS variable. This value applies to cards, buttons, inputs, and modals.
  radius: 8,
};

export default colors;
