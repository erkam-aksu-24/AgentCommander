/** Turkish server catalog: user-facing text the server writes (API errors, task notes, chat messages). Not agent prompts. */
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

export const tr = { http, dispatch, worktrees, devserver, chat, interview, changes, db, review, cleanup };
