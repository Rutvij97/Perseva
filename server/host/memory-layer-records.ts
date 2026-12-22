import { forgetBotMemoryJournal, journalFile } from "../memory-journal.ts";
import { deleteBotMemoryFiles } from "../message-db.ts";
import type { MemoryLayerRecords } from "./delete-leftovers.ts";

/** What a memory layer left outside its own folder: its journal and its rows in the message database. */
export const memoryLayerRecords: MemoryLayerRecords = {
  journalFile,
  forget(layer) {
    deleteBotMemoryFiles(layer);
    forgetBotMemoryJournal(layer);
  },
};
