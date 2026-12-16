/** The look of the app. Dark unless the person picks otherwise in Settings > Appearance. */
export const THEME_COOKIE = "cadence-theme";
export const THEMES = ["dark", "light", "system"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "dark";

export const parseTheme = (v: string | undefined): Theme => (THEMES as readonly string[]).includes(v ?? "") ? (v as Theme) : DEFAULT_THEME;
