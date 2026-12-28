import { asNow } from "../shared/earlier-names.ts";

/** A cloud computer made before its name's prefix changed is the same computer: every name the provider returns is
 * read as it would be written now, so the bot it was made for still owns it. The provider is only addressed by id. */
export const namedNow = (name: string): string => asNow(name, "psv-");
