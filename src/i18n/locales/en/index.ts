/** English server catalog. Each namespace satisfies Shape<typeof tr>, so a missing or extra key fails the build. */
import http from "./http.js";
import dispatch from "./dispatch.js";
import worktrees from "./worktrees.js";
import devserver from "./devserver.js";
import chat from "./chat.js";
import interview from "./interview.js";
import changes from "./changes.js";
import db from "./db.js";
import review from "./review.js";
import cleanup from "./cleanup.js";

export const en = { http, dispatch, worktrees, devserver, chat, interview, changes, db, review, cleanup };
