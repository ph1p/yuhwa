/** Registers the built-in plugins. Imported for its side effect by every entry point. */
import { use } from './core/plugin.ts';
import { builtins } from './plugins/index.ts';

use(...builtins);
