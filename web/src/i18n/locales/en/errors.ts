import type { Shape } from "../../core";
import type tr from "../tr/errors";

/** English messages for errors. */
export default {
  http: {
    badRequest: "The request is invalid.",
    forbidden: "You don't have permission for this action.",
    notFound: "The requested record wasn't found.",
    timeout: "The server didn't respond in time.",
    conflict: "This action conflicts with the current state; refresh the page and try again.",
    tooLarge: "The data you sent is too large.",
    tooMany: "Too many requests; wait a moment and try again.",
    server: "A server error occurred; try again shortly.",
    failed: "The request failed.",
  },
  requestTimeout: "The request timed out.",
  offline: "Can't reach the server.",
  unknown: "An unknown error occurred.",
} satisfies Shape<typeof tr>;
