import type { Language, Messages } from "../languages";
import de from "./de";
import es from "./es";
import fr from "./fr";
import it from "./it";
import nl from "./nl";
import pt from "./pt";

/** Every language's phrases. English needs none: each phrase is written in English in the code. */
export const MESSAGES: Record<Language, Messages> = { en: {}, es, fr, de, pt, it, nl };
