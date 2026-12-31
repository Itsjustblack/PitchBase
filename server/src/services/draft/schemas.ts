import { z } from "zod";

// Only the server checks this body; it names the suggestion being kept or discarded.
export const suggestionSchema = z.object({ key: z.uuid() });
