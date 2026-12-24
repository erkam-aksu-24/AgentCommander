import type { Tree } from "../../core.js";

/** Server messages for worktrees: commit errors and merge-check notes. Notes and commit messages are persisted. */
export default {
  /** Commit message of the snapshot taken before a worktree is removed (persisted in git history). */
  snapshotCommit: "AgentCommander: çalıştırma {label} kalan değişiklikleri (worktree kaldırılmadan önce)",
  statusFailed: "git durumu okunamadı",
  addFailed: "git add başarısız",
  commitFailed: "git commit başarısız",
  mergeCheck: {
    /** Prefix of the merge-check task note; also matched against existing notes to avoid duplicates. */
    mark: "Birleştirme denetimi",
    dirty: "çalışma klasöründe commit edilmemiş değişiklikler var ({workdir})",
    notMerged: "\"{branch}\" dalı projenin şu anki dalına birleştirilmemiş",
    note: "{mark}: görev \"bitti\" ama {why}. İş ana dala geçmemiş olabilir; dalı elle birleştirin (git merge --no-ff {branch}) ya da görevi yeniden açın. Worktree silinmedi."
  }
} satisfies Tree;
