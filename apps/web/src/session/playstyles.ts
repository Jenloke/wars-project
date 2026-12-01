import { AI_STYLES, DEFAULT_STYLE_ID, styleById } from '@tactics/ai';

/** The choice that has the computer pick its playstyle at random when the game starts. */
export const SURPRISE_STYLE = 'surprise';

export interface StyleChoice {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
}

/** Every playstyle a computer side can be given, then the random pick. */
export const STYLE_CHOICES: readonly StyleChoice[] = [
  ...AI_STYLES.map(({ id, name, summary }) => ({ id, name, summary })),
  {
    id: SURPRISE_STYLE,
    name: 'Surprise me',
    summary: 'Picks one of these styles at random when the game starts.',
  },
];

/** The style a new computer side starts with unless the player picks another. */
export const DEFAULT_STYLE_CHOICE = DEFAULT_STYLE_ID;

/**
 * The playstyle a computer side plays with for a choice: the style itself, or,
 * for "surprise me", one drawn at random. Saves record the drawn style, so a
 * loaded game is played the same way.
 */
export function resolveStyle(choice: string, random: () => number = Math.random): string {
  if (choice !== SURPRISE_STYLE) return choice;
  const index = Math.min(AI_STYLES.length - 1, Math.floor(random() * AI_STYLES.length));
  return AI_STYLES[index]!.id;
}

/** The name of the playstyle a computer side plays with. */
export function styleName(id: string | undefined): string {
  return styleById(id).name;
}
