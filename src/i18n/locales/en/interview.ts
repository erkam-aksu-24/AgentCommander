import type { Shape } from "../../core.js";
import type tr from "../tr/interview.js";

/** English server messages for interview. */
export default {
  answerAll: "Answer all the questions.",
  invalidAnswer: "Invalid answer.",
  draft: {
    invalidTeams: "Invalid team list.",
    tooManyTeams: "At most {max} teams.",
    invalidTeam: "Invalid team.",
    invalidTeamName: "Invalid team name: {name}",
    duplicateTeam: "Two teams with the same name: {name}",
    invalidSkill: "Invalid skill.",
    unknownSkill: "Unknown skill: {name}",
    tooManySkills: "At most {max} skills per team.",
    startCycle: "The start order creates a cycle."
  },
  stopped: "Stopped.",
  runFailed: "Run failed: {out}",
  unparsable: "The AI's reply could not be understood: {reason}",
  managerBusy: "The manager agent is busy with another job; try again shortly.",
  projectNotFound: "Project not found.",
  noInterview: "There is no active interview."
} satisfies Shape<typeof tr>;
