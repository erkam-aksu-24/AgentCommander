/** English catalog. Each namespace satisfies Shape<typeof tr>, so a missing or extra key fails the build. */
import common from "./common";
import shell from "./shell";
import chat from "./chat";
import commands from "./commands";
import errors from "./errors";
import board from "./board";
import projects from "./projects";
import interview from "./interview";
import models from "./models";
import usage from "./usage";
import teams from "./teams";
import skills from "./skills";
import live from "./live";
import cleanup from "./cleanup";
import memory from "./memory";

export const en = { common, shell, chat, commands, errors, board, projects, interview, models, usage, teams, skills, live, cleanup, memory };
