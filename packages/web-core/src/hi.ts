import { HI_A } from './hi-a';
import { HI_B } from './hi-b';
import { HI_C } from './hi-c';

/** Hindi translations. English text is the key; anything missing falls back to the English. */
export const HI: Record<string, string> = { ...HI_A, ...HI_B, ...HI_C };
