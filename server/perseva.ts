// First: settings given under an earlier prefix are read under their names now by everything loaded after this.
import "../electron/earlier-settings.mjs";
import { main } from "./cli.ts";
import { endQuietlyOnClosedPipe, exitAfterFlush } from "./exit.ts";
// The sentinel, run from here, reads the server's own lines back in every language it writes them in.

endQuietlyOnClosedPipe();
main().then(exitAfterFlush, (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  exitAfterFlush(1);
});
