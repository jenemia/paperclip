import { createContext } from "react";

/**
 * The task's playable audio attachments, by attachment id, with their file
 * names. Links to these files play in place; other links keep their address.
 */
export const AudioAttachmentsContext = createContext<ReadonlyMap<string, string> | null>(null);
